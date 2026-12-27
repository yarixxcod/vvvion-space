import { getSql } from "@/lib/db";
import { FORGE_STEPS, forgeWriting, MAX_FORGE_SNAPSHOT, mergeForgeFiles, parseForgeProposal, type ForgeProposal } from "@/lib/forge-project";
import { openForge, readForgeBook, saveForge, type ForgeBook } from "@/lib/social/forge-store.server";

/** How an answer of the model reaches the project. */
export type ForgeWay = "now" | "review" | "auto";
export type ForgeRunStatus = "queued" | "running" | "done" | "failed" | "stopped";
/** What the page may see. "saved" grows with every step that has reached the project on the Disk. */
export type ForgeRunView = { id: string; project: string; task: string; way: ForgeWay; status: ForgeRunStatus; step: number; steps: number; writing: string[]; proposal: ForgeProposal | null; summary: string; pending: string; error: string; rev: number; at: number };
type Lang = "ru" | "en" | "kk";
type Row = {
  id: string; user_id: string; project_id: string; model: string; lang: Lang; way: ForgeWay; task: string; active: string; pending: string; step: number; status: ForgeRunStatus;
  writing: unknown; proposal: unknown; summary: string; error: string; tries: number; rev: number; created_at: Date | string;
};

const WORKER = crypto.randomUUID();
const MAX_RUNNING = 3, MAX_OPEN = 3, LEASE_SECONDS = 60, STEP_MS = 9 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const running = new Map<string, AbortController>();
/** Who has the page open now: such a person sees the end without a notification. */
const watched = new Map<string, number>();
const json = <T>(value: unknown, fallback: T): T => { if (typeof value === "string") { try { return JSON.parse(value) as T; } catch { return fallback; } } return (value as T | null | undefined) ?? fallback; };
const stepsOf = (way: ForgeWay) => (way === "auto" ? FORGE_STEPS : 1);
const view = (row: Row): ForgeRunView => ({
  id: row.id, project: row.project_id, task: row.task, way: row.way, status: row.status, step: row.step, steps: stepsOf(row.way), writing: json<string[]>(row.writing, []), proposal: json<ForgeProposal | null>(row.proposal, null),
  summary: row.summary, pending: row.pending, error: row.error, rev: row.rev, at: new Date(row.created_at).getTime(),
});

export async function startForgeRun(userId: string, input: { project: string; model: string; lang: Lang; way: ForgeWay; task: string; active: string }): Promise<ForgeRunView> {
  const sql = await getSql();
  if (!await openForge(userId, input.project)) throw new Error("Проект не найден");
  const id = crypto.randomUUID();
  // A waiting proposal of an earlier request is over once a new one begins.
  await sql`update forge_runs set proposal = null where user_id = ${userId} and project_id = ${input.project} and proposal is not null`;
  const made = await sql<Row>`
    insert into forge_runs (id, user_id, project_id, model, lang, way, task, active)
    select ${id}::uuid, ${userId}, ${input.project}, ${input.model}, ${input.lang}, ${input.way}, ${input.task}, ${input.active}
    where (select count(*) from forge_runs where user_id = ${userId} and status in ('queued', 'running')) < ${MAX_OPEN}
    on conflict do nothing returning *`;
  if (!made[0]) throw new Error("Forge уже работает. Дождитесь конца или остановите прошлое задание.");
  watched.set(id, Date.now());
  void pumpForge();
  return view(made[0]);
}

/** The last work in this project, or nothing. */
export async function readForgeRun(userId: string, project: string): Promise<ForgeRunView | null> {
  const sql = await getSql();
  const [row] = await sql<Row>`select * from forge_runs where user_id = ${userId} and project_id = ${project} order by created_at desc limit 1`;
  if (!row) return null;
  watched.set(row.id, Date.now());
  if (watched.size > 500) for (const [key, at] of watched) if (Date.now() - at > 60_000) watched.delete(key);
  return view(row);
}
export async function openForgeRuns(userId: string): Promise<{ project: string; status: ForgeRunStatus; step: number; steps: number }[]> {
  const sql = await getSql();
  const rows = await sql<Row>`select * from forge_runs where user_id = ${userId} and status in ('queued', 'running')`;
  return rows.map((row) => ({ project: row.project_id, status: row.status, step: row.step, steps: stepsOf(row.way) }));
}
/** The proposal was applied, or refused. */
export async function closeForgeProposal(userId: string, id: string) {
  if (!UUID.test(id)) return;
  const sql = await getSql();
  await sql`update forge_runs set proposal = null, rev = rev + 1 where id = ${id}::uuid and user_id = ${userId}`;
}
export async function stopForgeRuns(userId: string, project: string) {
  const sql = await getSql();
  const rows = await sql<{ id: string }>`update forge_runs set status = 'stopped', worker = null, lease_until = null, writing = '[]'::jsonb, rev = rev + 1, updated_at = now(), finished_at = now()
    where user_id = ${userId} and project_id = ${project} and status in ('queued', 'running') returning id::text as id`;
  for (const row of rows) running.get(row.id)?.abort(new DOMException("stopped", "AbortError"));
}
export async function pruneForgeRuns() {
  const sql = await getSql();
  await sql`delete from forge_runs where status in ('done', 'failed', 'stopped') and updated_at < now() - interval '30 days'`;
}

let pumping = false;
/** Called after every start, after every end and once a minute, so that a restart of the site loses nothing. */
export async function pumpForge(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    while (running.size < MAX_RUNNING) {
      const sql = await getSql();
      const [row] = await sql<Row>`
        update forge_runs set status = 'running', worker = ${WORKER}, lease_until = now() + ${LEASE_SECONDS} * interval '1 second', tries = tries + 1, rev = rev + 1, updated_at = now()
        where id = (
          select r.id from forge_runs r where (r.status = 'queued' or (r.status = 'running' and r.lease_until < now()))
            and not exists (select 1 from forge_runs o where o.user_id = r.user_id and o.id <> r.id and o.status = 'running' and o.lease_until >= now())
          order by r.created_at limit 1 for update skip locked
        ) returning *`;
      if (!row) break;
      const control = new AbortController();
      running.set(row.id, control);
      void work(row, control).catch((error) => console.error("[forge]", error instanceof Error ? error.name : "error"))
        .finally(() => { running.delete(row.id); void pumpForge(); });
    }
  } catch (error) { console.error("[forge] queue", error instanceof Error ? error.name : "error"); }
  finally { pumping = false; }
}

/** One question to the model, by the same way as the chat of this person: the same limits, access and choice of provider. */
async function ask(row: Row, content: string, signal: AbortSignal, onText: (text: string) => void): Promise<{ text: string } | { error: string; again: boolean }> {
  const { handleChat } = await import("@/lib/ai/proxy.server");
  const answer = await handleChat(new Request("https://vvvion.space/api/chat", {
    method: "POST", signal, headers: { "content-type": "application/json", "x-vvvion-lang": row.lang },
    body: JSON.stringify({ scope: "forge", kind: "builtin", model: row.model, messages: [{ role: "user", content }] }),
  }), { mobileActorId: row.user_id });
  if (!answer.ok || !answer.body) {
    const body = await answer.json().catch(() => null) as { message?: string } | null;
    return { error: body?.message?.slice(0, 500) || "", again: answer.status >= 500 };
  }
  const reader = answer.body.getReader();
  const words = new TextDecoder();
  let buffer = "", text = "", error = "", done = false, final = false;
  const take = (raw: string) => {
    let event = "message", data = "";
    for (const line of raw.split("\n")) { if (line.startsWith("event:")) event = line.slice(6).trim(); else if (line.startsWith("data:")) data += line.slice(5).trim(); }
    if (!data) return;
    let body: { text?: string; message?: string; detail?: string; terminal?: boolean };
    try { body = JSON.parse(data) as typeof body; } catch { return; }
    if (event === "delta" && body.text) { text += body.text; onText(text); }
    else if (event === "error" && body.message) { error = [body.message, body.detail].filter(Boolean).join("\n").slice(0, 500); final = body.terminal === true; }
    else if (event === "done") done = true;
  };
  try {
    while (!done && !error && text.length < 260_000) {
      const next = await reader.read();
      if (next.done) break;
      buffer = (buffer + words.decode(next.value, { stream: true })).replace(/\r\n/g, "\n");
      for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) { take(buffer.slice(0, end)); buffer = buffer.slice(end + 2); }
    }
    if (buffer.trim()) take(buffer);
  } finally { await reader.cancel().catch(() => undefined); }
  signal.throwIfAborted();
  return error ? { error, again: !final } : { text };
}

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
  signal.addEventListener("abort", stop, { once: true });
});

async function work(row: Row, control: AbortController) {
  const sql = await getSql();
  let writing: string[] = [], dirty = false, last = Date.now();
  const own = async (patch: { writing: string[] }) => (await sql<{ id: string }>`
    update forge_runs set writing = ${JSON.stringify(patch.writing)}::jsonb, rev = rev + 1, updated_at = now(), lease_until = now() + ${LEASE_SECONDS} * interval '1 second'
    where id = ${row.id}::uuid and worker = ${WORKER} and status = 'running' returning id`).length > 0;
  const timer = setInterval(() => {
    if (!dirty && Date.now() - last < 15_000) return;
    dirty = false; last = Date.now();
    void own({ writing }).then((mine) => { if (!mine) control.abort(new DOMException("stopped", "AbortError")); }).catch(() => undefined);
  }, 1_200);
  const end = async (status: "done" | "failed", summary: string, error = "", proposal: ForgeProposal | null = null) => {
    clearInterval(timer);
    const rows = await sql<{ id: string }>`update forge_runs set status = ${status}, summary = ${summary.slice(0, 2_000)}, error = ${error}, proposal = ${proposal ? JSON.stringify(proposal) : null}::jsonb, writing = '[]'::jsonb,
      worker = null, lease_until = null, rev = rev + 1, updated_at = now(), finished_at = now() where id = ${row.id}::uuid and worker = ${WORKER} and status = 'running' returning id`;
    if (rows.length && Date.now() - (watched.get(row.id) ?? 0) > 8_000) await tell(row, status, summary).catch(() => undefined);
  };
  let summary = row.summary;
  try {
    if (row.tries > 4) { await end("failed", summary, "error"); return; }
    let pending = row.pending;
    for (let step = row.step; step < stepsOf(row.way); step += 1) {
      const signal = AbortSignal.any([control.signal, AbortSignal.timeout(STEP_MS)]);
      const now = await openForge(row.user_id, row.project_id);
      if (!now) { await end("failed", summary, "missing"); return; }
      const book = readForgeBook(now.body);
      let found: ForgeProposal | null = null, failure = "error";
      for (let attempt = 0; attempt < 3 && !found; attempt += 1) {
        if (attempt) await pause(attempt * 4_000, signal);
        writing = []; dirty = true;
        let looked = 0;
        const said = await ask(row, snapshot(row, book, step, pending, failure === "invalid"), signal, (text) => {
          if (Date.now() - looked < 400) return;
          looked = Date.now();
          const files = forgeWriting(text);
          if (files.length !== writing.length) { writing = files; dirty = true; }
        });
        if ("error" in said) { failure = said.error || "error"; if (!said.again) break; continue; }
        found = parseForgeProposal(said.text);
        if (!found) failure = "invalid";
      }
      if (!found) { await end("failed", summary, failure); return; }
      const saved = await keepStep(row, found, step, step ? pending : row.task);
      if (saved !== "ok") { await end("failed", summary, saved); return; }
      summary = found.summary;
      if (row.way === "review") { await end("done", summary, "", found.files.length ? found : null); return; }
      const more = found.next && found.next !== pending ? found.next : "";
      pending = found.files.length ? more : "";
      const mine = await sql<{ id: string }>`update forge_runs set step = ${step + 1}, pending = ${pending}, summary = ${summary}, tries = 1, rev = rev + 1, updated_at = now(), lease_until = now() + ${LEASE_SECONDS} * interval '1 second'
        where id = ${row.id}::uuid and worker = ${WORKER} and status = 'running' returning id`;
      if (!mine.length) return;
      if (!pending) break;
    }
    await end("done", summary);
  } catch (error) {
    if (control.signal.aborted) return;
    const late = error instanceof Error && error.name === "TimeoutError";
    console.error("[forge] run", late ? "time limit" : error instanceof Error ? error.message.slice(0, 160) : "error");
    await end("failed", summary, late ? "time" : "error");
  } finally { clearInterval(timer); }
}

function snapshot(row: Row, book: ForgeBook, step: number, pending: string, again: boolean): string {
  const context = JSON.stringify({ active: row.active, mode: row.way === "auto" ? "Auto" : "Review", step: step + 1, remaining: stepsOf(row.way) - step - 1, pending,
    ...(again ? { note: "The previous reply was not valid JSON or was cut. Return one complete JSON object, shorter files, nothing else." } : {}),
    recent: book.history.slice(-4).map((turn) => [turn.task.slice(0, 200), turn.summary.slice(0, 260)]) });
  const whole = JSON.stringify({ task: row.task, project: book.files, context });
  return whole.length <= MAX_FORGE_SNAPSHOT ? whole : JSON.stringify({ task: row.task, project: book.files });
}

/** The files of the answer go over the project as it is at this moment: edits made meanwhile in another window stay. */
async function keepStep(row: Row, found: ForgeProposal, step: number, asked: string): Promise<"ok" | "full" | "limit" | "missing" | "error"> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const now = await openForge(row.user_id, row.project_id);
    if (!now) return "missing";
    const book = readForgeBook(now.body);
    const files = row.way === "review" || !found.files.length ? book.files : mergeForgeFiles(book.files, found.files);
    if (!files) return "limit";
    const name = !step && book.name === "Forge" ? row.task.slice(0, 42) : book.name;
    const body = JSON.stringify(readForgeBook(JSON.stringify({ name, files, history: [...book.history, { task: asked, summary: found.summary }] })));
    const saved = await saveForge(row.user_id, { id: row.project_id, version: now.version, body });
    if (saved.op === "saved") return "ok";
    if (saved.op === "full") return "full";
  }
  return "error";
}

async function tell(row: Row, status: "done" | "failed", summary: string) {
  const [{ pushForge }, sql] = [await import("@/lib/social/push.server"), await getSql()];
  const [file] = await sql<{ name: string }>`select name from disk_files where id = ${row.project_id} and user_id = ${row.user_id}`;
  await pushForge(row.user_id, row.id, row.project_id, file?.name.replace(/\.forge\.json$/, "") || "Forge", status, summary);
}
