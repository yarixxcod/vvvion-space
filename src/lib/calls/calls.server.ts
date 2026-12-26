import { createHash, createHmac } from "node:crypto";
import { getSql, type Sql } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { asDevice, asSignals, callNote, LOST_SECONDS, RING_SECONDS, STUN, type CallReason, type CallSignal, type CallState, type CallView, type IceServer } from "./core";

type Row = {
  id: string; room_id: string; caller_id: string; callee_id: string; video: boolean; state: CallState; reason: CallReason | null;
  caller_device: string; callee_device: string | null; at: string; answered: string | null; seconds: number;
  caller_name: string; caller_image: string | null; callee_name: string; callee_image: string | null;
};

// ---------- waiting ----------
// One process serves the site, so whoever waits here is woken the moment something changes. The clock is only a safety net.
const waiting = new Map<string, Set<() => void>>();
let waiters = 0;
function wake(...keys: string[]) { for (const key of keys) for (const go of [...waiting.get(key) ?? []]) go(); }
function pause(key: string, ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const all = waiting.get(key) ?? new Set();
    waiting.set(key, all);
    waiters++;
    const done = () => {
      if (!all.delete(done)) return;
      waiters--;
      if (!all.size && waiting.get(key) === all) waiting.delete(key);
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    all.add(done);
    signal.addEventListener("abort", done, { once: true });
    if (signal.aborted) done();
  });
}

/** Starts to wait before looking, so news that come while the database answers are not slept through. */
function watch(key: string, ms: number, signal: AbortSignal) {
  const drop = new AbortController();
  return { nap: pause(key, ms, AbortSignal.any([signal, drop.signal])), leave: () => drop.abort() };
}

const pick = (sql: Sql, id: string) => sql<Row>`
  select c.id, c.room_id, c.caller_id, c.callee_id, c.video, c.state, c.reason, c.caller_device, c.callee_device,
         c.created_at::text as at, c.answered_at::text as answered, coalesce(extract(epoch from (now() - c.answered_at)), 0)::float as seconds,
         coalesce(a.name, 'Участник') as caller_name, a.image as caller_image, coalesce(b.name, 'Участник') as callee_name, b.image as callee_image
  from calls c join "user" a on a.id = c.caller_id join "user" b on b.id = c.callee_id where c.id = ${id}`;

function view(row: Row, userId: string): CallView {
  const mine = row.caller_id === userId;
  return {
    id: row.id, roomId: row.room_id, video: row.video, state: row.state, reason: row.reason, mine, at: row.at, answeredAt: row.answered,
    peer: mine ? { id: row.callee_id, name: row.callee_name, image: row.callee_image } : { id: row.caller_id, name: row.caller_name, image: row.caller_image },
  };
}
async function own(sql: Sql, userId: string, id: unknown): Promise<Row> {
  const row = typeof id === "string" && /^[0-9a-f-]{36}$/.test(id) ? (await pick(sql, id))[0] : undefined;
  if (!row || (row.caller_id !== userId && row.callee_id !== userId)) throw new Error("Звонок уже завершён");
  return row;
}

/** Ends a call once, whoever is first, and tells everyone about it. */
async function finish(sql: Sql, row: Row, reason: CallReason) {
  const won = await sql`update calls set state = 'ended', reason = ${reason}, ended_at = now() where id = ${row.id} and state <> 'ended' returning id`;
  if (!won.length) return;
  await sql`delete from call_signals where call_id = ${row.id}`;
  wake(`call:${row.id}`, `user:${row.callee_id}`);
  if (row.state === "ringing") void import("@/lib/social/push.server").then((push) => push.pushCallOver(row.callee_id, row.id)).catch(() => undefined);
  if (reason === "elsewhere") return;
  const note = callNote(row.video, reason === "lost" ? "done" : reason, row.seconds);
  void import("@/lib/social/messenger").then((chat) => chat.deliverRoomMessage(row.caller_id, { roomId: row.room_id, body: note, files: [], replyToId: null })).catch(() => undefined);
}
/** Nobody answered, or a side vanished without a word. */
async function sweep(sql: Sql, userId: string) {
  const old = await sql<{ id: string; ringing: boolean }>`
    select id, state = 'ringing' as ringing from calls where state <> 'ended' and (caller_id = ${userId} or callee_id = ${userId}) and (
      (state = 'ringing' and (created_at < now() - ${RING_SECONDS} * interval '1 second' or caller_seen < now() - 20 * interval '1 second'))
      or (state = 'active' and least(caller_seen, coalesce(callee_seen, answered_at)) < now() - ${LOST_SECONDS} * interval '1 second'))`;
  for (const item of old) { const [row] = await pick(sql, item.id); if (row) await finish(sql, row, item.ringing ? "missed" : "lost"); }
}

export async function startCall(userId: string, input: Record<string, unknown>) {
  const device = asDevice(input.device);
  const roomId = typeof input.roomId === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(input.roomId) ? input.roomId : "";
  const { assertCallableRoom } = await import("@/lib/social/messenger");
  const { allowPush, pushCall } = await import("@/lib/social/push.server");
  const sql = await getSql();
  await assertActive(userId);
  const peer = await assertCallableRoom(roomId, userId);
  if (!allowPush(`call:${userId}`, 20)) throw new Error("Слишком много звонков. Подождите немного");
  const ice = iceServers(userId);
  // The other side will need its own servers in a moment: they are ready before the person picks up.
  void iceServers(peer);
  await Promise.all([sweep(sql, userId), sweep(sql, peer)]);
  // Both pressed the button at once: the later one simply answers.
  const [theirs] = await sql<{ id: string }>`select id from calls where caller_id = ${peer} and callee_id = ${userId} and state = 'ringing' order by created_at desc limit 1`;
  if (theirs) return answerCall(userId, { id: theirs.id, device });
  for (const mine of await sql<{ id: string }>`select id from calls where state <> 'ended' and (caller_id = ${userId} or (callee_id = ${userId} and state = 'active'))`) {
    const [row] = await pick(sql, mine.id);
    if (row) await finish(sql, row, row.state === "ringing" ? "missed" : "done");
  }
  const busy = await sql`select 1 from calls where state <> 'ended' and (caller_id = ${peer} or callee_id = ${peer}) limit 1`;
  const id = crypto.randomUUID();
  await sql`insert into calls (id, room_id, caller_id, callee_id, video, caller_device) values (${id}, ${roomId}, ${userId}, ${peer}, ${input.video === true}, ${device})`;
  let [row] = await pick(sql, id);
  if (!row) throw new Error("Звонок не начался");
  if (busy.length) { await finish(sql, row, "busy"); [row] = await pick(sql, id); }
  else {
    wake(`user:${peer}`);
    void pushCall(peer, { id, roomId, name: row.caller_name, image: row.caller_image, video: row.video }).catch(() => undefined);
  }
  return { call: view(row!, userId), ice: busy.length ? [] : await ice, signals: [] as CallSignal[] };
}

export async function answerCall(userId: string, input: Record<string, unknown>) {
  const device = asDevice(input.device);
  const ice = iceServers(userId);
  const sql = await getSql();
  const row = await own(sql, userId, input.id);
  if (row.callee_id !== userId) throw new Error("Звонок уже завершён");
  const won = await sql`update calls set state = 'active', callee_device = ${device}, answered_at = now(), callee_seen = now(), caller_seen = now()
    where id = ${row.id} and state = 'ringing' and created_at > now() - ${RING_SECONDS + 5} * interval '1 second' returning id`;
  if (!won.length && !(row.state === "active" && row.callee_device === device)) throw new Error(row.state === "active" ? "На звонок ответили на другом устройстве" : "Звонок уже завершён");
  wake(`call:${row.id}`, `user:${userId}`);
  void import("@/lib/social/push.server").then((push) => push.pushCallOver(userId, row.id)).catch(() => undefined);
  const [now] = await pick(sql, row.id);
  return { call: view(now!, userId), ice: await ice, signals: [] as CallSignal[] };
}

export async function endCall(userId: string, input: Record<string, unknown>) {
  const sql = await getSql();
  const row = await own(sql, userId, input.id);
  // A second phone of the same person must not cut the talk of the first one.
  const device = asDevice(input.device);
  if (row.state === "active" && device !== (row.caller_id === userId ? row.caller_device : row.callee_device)) return { ok: true as const };
  await finish(sql, row, row.state === "active" ? "done" : row.callee_id === userId ? "declined" : "missed");
  return { ok: true as const };
}

export async function signalCall(userId: string, input: Record<string, unknown>) {
  const items = asSignals(input.items);
  const sql = await getSql();
  const row = await own(sql, userId, input.id);
  const device = asDevice(input.device);
  // The caller may write while it still rings: the other side gets the letters only after picking up, and then they are already here.
  const early = row.state === "ringing" && row.caller_id === userId;
  if (!(row.state === "active" || early) || device !== (row.caller_id === userId ? row.caller_device : row.callee_device)) throw new Error("Звонок уже завершён");
  const added = await sql`insert into call_signals (call_id, from_id, kind, payload)
    select ${row.id}::text, ${userId}::text, item ->> 'kind', item -> 'payload' from jsonb_array_elements(${JSON.stringify(items)}::jsonb) with ordinality as list(item, at)
    where (select count(*) from call_signals where call_id = ${row.id}) + ${items.length}::int <= 600 order by at returning id`;
  if (!added.length) throw new Error("Слишком много сигналов звонка");
  wake(`call:${row.id}`);
  return { ok: true as const };
}

/** The state of one call and what the other side has sent since `since`. Waits up to `wait` for news. */
export async function followCall(userId: string, query: URLSearchParams, signal: AbortSignal) {
  const sql = await getSql();
  const device = asDevice(query.get("device"));
  const since = Math.max(0, Number(query.get("since")) || 0);
  const known = query.get("state") ?? "";
  const until = Date.now() + (query.get("wait") === "1" && waiters < 260 ? 20_000 : 0);
  let row = await own(sql, userId, query.get("id"));
  const mine = row.caller_id === userId;
  let kept = 0;
  for (;;) {
    const { nap, leave } = watch(`call:${row.id}`, Math.min(7_000, Math.max(200, until - Date.now())), signal);
    try {
      // "I am here" is written now and then, not on every letter: the letters must not wait for it.
      const keep = row.state !== "ended" && Date.now() - kept > 5_000 ? (async () => {
        kept = Date.now();
        if (mine) { if (row.caller_device === device) await sql`update calls set caller_seen = now() where id = ${row.id}`; }
        else if (row.state === "ringing" || row.callee_device === device) await sql`update calls set callee_seen = now() where id = ${row.id}`;
        await sweep(sql, userId);
      })() : null;
      keep?.catch(() => undefined);
      const now = view(row, userId);
      // Answered on another device of the same person: this one goes silent.
      if (!mine && row.state === "active" && row.callee_device !== device) return { call: { ...now, state: "ended" as const, reason: "elsewhere" as const }, signals: [] };
      const signals = row.state === "active" ? await sql<{ id: string | number; kind: CallSignal["kind"]; payload: Record<string, unknown> }>`
        select id, kind, payload from call_signals where call_id = ${row.id} and from_id <> ${userId} and id > ${since} order by id limit 200` : [];
      if (signals.length || row.state !== known && row.state !== "active") return { call: now, signals: signals.map((item) => ({ ...item, id: Number(item.id) })) };
      if (keep) {
        await keep;
        const before = row.state;
        [row] = (await pick(sql, row.id)) as [Row];
        if (row.state !== before) continue;
      }
      if (row.state !== known || row.state === "ended" || Date.now() >= until || signal.aborted) return { call: view(row, userId), signals: [] };
      await nap;
    } finally { leave(); }
    [row] = (await pick(sql, row.id)) as [Row];
  }
}

/** A call that rings for this person right now, or null. */
export async function ringingFor(userId: string, query: URLSearchParams, signal: AbortSignal) {
  const sql = await getSql();
  const known = query.get("known") ?? "";
  const until = Date.now() + (query.get("wait") === "1" && waiters < 260 ? 24_000 : 0);
  for (;;) {
    const { nap, leave } = watch(`user:${userId}`, Math.min(12_000, Math.max(200, until - Date.now())), signal);
    const [found] = await sql<{ id: string }>`select id from calls where callee_id = ${userId} and state = 'ringing'
      and created_at > now() - ${RING_SECONDS} * interval '1 second' and caller_seen > now() - 20 * interval '1 second' order by created_at desc limit 1`;
    if ((found?.id ?? "") !== known || Date.now() >= until || signal.aborted) {
      leave();
      const row = found ? (await pick(sql, found.id))[0] : undefined;
      return { call: row ? view(row, userId) : null };
    }
    await nap;
  }
}

// ---------- how two devices find each other ----------

type Relay = { kind: "cloudflare" | "turn"; address: string; secret: string };
async function relay(): Promise<Relay | null> {
  const sql = await getSql();
  const [row] = await sql<Relay>`select kind, address, secret from call_relay where id = 1`;
  if (!row) return null;
  const { openBotToken } = await import("@/lib/social/telegram-secret.server");
  return { ...row, secret: openBotToken(row.secret) };
}
export async function relayServers(row: Relay, userId: string): Promise<IceServer[]> {
  if (row.kind === "turn") {
    // The usual scheme of coturn (use-auth-secret): a name with its last minute, signed by the shared secret.
    const username = `${Math.floor(Date.now() / 1000) + 4 * 3600}:${createHash("sha256").update(userId).digest("hex").slice(0, 16)}`;
    const credential = createHmac("sha1", row.secret).update(username).digest("base64");
    return [{ urls: [`turn:${row.address}?transport=udp`, `turn:${row.address}?transport=tcp`], username, credential }];
  }
  const answer = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${row.address}/credentials/generate-ice-servers`, {
    method: "POST", headers: { authorization: `Bearer ${row.secret}`, "content-type": "application/json" },
    body: JSON.stringify({ ttl: 4 * 3600 }), signal: AbortSignal.timeout(5_000), redirect: "error",
  });
  if (!answer.ok) throw new Error(answer.status === 401 || answer.status === 403 ? "Cloudflare не принял токен" : answer.status === 404 ? "Cloudflare не знает такого ключа TURN" : `Cloudflare ответил ${answer.status}`);
  const body = await answer.json() as { iceServers?: unknown };
  return (Array.isArray(body.iceServers) ? body.iceServers : [body.iceServers]).flatMap((item) => {
    const row = item as { urls?: unknown; username?: unknown; credential?: unknown } | undefined;
    // Browsers wait long for the port 53 address, and nobody needs it.
    const urls = (Array.isArray(row?.urls) ? row.urls : [row?.urls]).filter((url): url is string => typeof url === "string" && /^(?:stun|turns?):/.test(url) && !/:53(?:\?|$)/.test(url));
    return urls.length ? [{ urls, ...(typeof row?.username === "string" && typeof row.credential === "string" ? { username: row.username, credential: row.credential } : {}) }] : [];
  });
}
// Keys of the relay live for four hours. Asking Cloudflare anew on every ring made people wait for nothing.
const keys = new Map<string, { until: number; ice: Promise<IceServer[]> }>();
export function forgetRelay() { keys.clear(); }
export async function iceServers(userId: string): Promise<IceServer[]> {
  const now = Date.now();
  let found = keys.get(userId);
  if (!found || found.until < now) {
    const fresh = { until: now + 2 * 3_600_000, ice: Promise.resolve(STUN) };
    fresh.ice = (async () => {
      try {
        const row = await relay();
        return row ? [...STUN, ...await relayServers(row, userId)] : STUN;
      } catch (error) {
        // Without the relay most calls still connect directly.
        console.warn("[calls] relay unavailable", error instanceof Error ? error.message : "");
        fresh.until = Date.now() + 60_000;
        return STUN;
      }
    })();
    if (keys.size > 2_000) for (const [id, item] of keys) if (item.until < now || keys.size > 2_000) keys.delete(id);
    keys.set(userId, found = fresh);
  }
  // A slow relay must not hold the ring.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([found.ice, new Promise<IceServer[]>((go) => { timer = setTimeout(() => go(STUN), 2_500); })]); }
  finally { clearTimeout(timer); }
}

export async function callRead(request: Request, userId: string) {
  const query = new URL(request.url).searchParams;
  return query.has("id") ? followCall(userId, query, request.signal) : ringingFor(userId, query, request.signal);
}
export async function callAct(userId: string, body: Record<string, unknown>) {
  switch (body.action) {
    case "start": return startCall(userId, body);
    case "answer": return answerCall(userId, body);
    case "end": return endCall(userId, body);
    case "signal": return signalCall(userId, body);
    default: throw new Error("Действие не найдено");
  }
}

/** Old calls are of no use to anyone: the chat keeps the note. */
export async function purgeCalls() {
  const sql = await getSql();
  await sql`delete from calls where (state = 'ended' and ended_at < now() - interval '2 days') or created_at < now() - interval '3 days'`;
}
