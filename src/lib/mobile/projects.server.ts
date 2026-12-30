import { asCloudChat } from "@/lib/ai/cloud";
import { showChatTitle } from "@/lib/ai/defaults";
import { artifactFile, artifactFileName, artifactHeading, documentExcerpt, extractArtifacts, findArtifact, forgeProjectOf, revisePrompt, type Artifact, type ArtifactKind, type ArtifactVersion } from "@/lib/artifacts";
import { getSql } from "@/lib/db";
import { MAX_FORGE_FILE } from "@/lib/forge-project";
import { DISK_ID } from "@/lib/social/disk-path";
import { MAIN_ORIGIN as SITE_URL } from "@/lib/site-hosts";
import { mobileError } from "./http.server";

/** The same things as on the page "Projects": work of Forge and finished results of the chats. */
const SAVED = /^[0-9a-f-]{36}$/, KEY_MAX = 300;
type Entry = Artifact & { savedId?: string; auto?: boolean; link?: string };
const word = (value: unknown, size = 200) => (typeof value === "string" ? value.trim().slice(0, size) : "");
const cleanName = (name: string) => name.replace(/\.forge\.json$/, "");
const said = async <T>(work: () => Promise<T>): Promise<T> => {
  try { return await work(); } catch (error) {
    if (error instanceof Error && /^[А-ЯЁ]/.test(error.message) && error.message.length < 180) return mobileError(/не найден/i.test(error.message) ? 404 : 400, error.message);
    throw error;
  }
};

/** Titles only, for the search. */
export async function projectTitles(userId: string) {
  const [live, saved] = await Promise.all([madeIn(userId), savedOf(userId)]);
  return merge(live, saved).map((item) => ({ key: item.key, title: artifactHeading(item), kind: item.kind, chat: item.chatTitle, at: item.updatedAt }));
}
async function savedOf(userId: string, key?: string): Promise<Entry[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; source_key: string; title: string; kind: ArtifactKind; lang: string; chat_id: string; versions: string; at: string; auto: boolean; token: string | null }>`
    select a.id, a.source_key, a.title, a.kind, a.lang, a.chat_id, a.versions, a.auto, (extract(epoch from a.updated_at) * 1000)::bigint::text as at, l.token
    from saved_artifacts a left join project_links l on l.artifact_id = a.id
    where a.user_id = ${userId} and (${key ?? null}::text is null or a.source_key = ${key ?? null}) order by a.updated_at desc limit 400`;
  return rows.map((row) => ({ savedId: row.id, auto: row.auto, key: row.source_key, title: row.title, kind: row.kind, lang: row.lang, chatId: row.chat_id, chatTitle: "", updatedAt: Number(row.at) || 0,
    versions: JSON.parse(row.versions) as ArtifactVersion[], ...(row.token ? { link: `${SITE_URL}/w/${row.token}` } : {}) }));
}

/** Only conversations with a fenced block can hold a finished thing. */
async function madeIn(userId: string, chatId?: string): Promise<Entry[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; title: string; messages: unknown }>`select id, title, messages from saved_chats
      where user_id = ${userId} and (${chatId ?? null}::text is null or id = ${chatId ?? null}) order by updated_at desc limit 80`;
  await (await import("@/lib/ai/chat-seal.server")).openChats(rows);
  return rows.flatMap((row) => {
    if (!(row.messages as { content?: unknown }[]).some((item) => typeof item?.content === "string" && /```|~~~/.test(item.content))) return [];
    try {
      const chat = asCloudChat({ id: row.id, title: row.title, createdAt: 0, updatedAt: 0, messages: row.messages as never });
      return extractArtifacts({ id: chat.id, title: showChatTitle(chat.title), messages: chat.messages });
    } catch { return []; } // One broken conversation must not hide the rest.
  });
}

function merge(live: Entry[], kept: Entry[]): Entry[] {
  const saved = new Map(kept.map((item) => [item.key, item]));
  const merged = live.map((item) => {
    const own = saved.get(item.key);
    saved.delete(item.key);
    return own ? { ...item, title: own.title, savedId: own.savedId, auto: own.auto, link: own.link } : item;
  });
  return [...merged, ...saved.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

async function entryOf(userId: string, key: string): Promise<Entry> {
  if (!key || key.length > KEY_MAX) return mobileError(404, "Проект не найден");
  const chatId = /^([\w-]{8,80}):/.exec(key)?.[1];
  const [live, saved] = await Promise.all([chatId && !/^(?:forge|file):/.test(key) ? madeIn(userId, chatId) : [], savedOf(userId, key)]);
  return merge(live.filter((item) => item.key === key), saved)[0] ?? mobileError(404, "Проект не найден");
}

/** The phone knows a page of a chat by its text only. */
async function entryIn(userId: string, chatId: string, code: string): Promise<Entry> {
  if (!/^[\w-]{8,80}$/.test(chatId) || !code.trim() || code.length > 600_000) return mobileError(404, "Проект не найден");
  const found = findArtifact(await madeIn(userId, chatId), code)?.artifact ?? mobileError(404, "Сначала дождитесь конца ответа");
  return entryOf(userId, found.key);
}

function shortOf(item: Entry) {
  const code = item.versions.at(-1)?.code ?? "", file = artifactFile(item);
  return {
    key: item.key, title: artifactHeading(item), kind: item.kind, lang: item.lang, chatId: item.chatId, chat: item.chatTitle, at: item.updatedAt, versions: item.versions.length,
    saved: Boolean(item.savedId), auto: item.auto === true, link: item.link ?? null, forge: forgeProjectOf(item.key), fileName: file?.name ?? artifactFileName(item),
    ...(file ? { url: file.url, size: file.bytes } : { size: Buffer.byteLength(code) }),
    text: item.kind === "document" ? documentExcerpt(code).slice(0, 320) : item.kind === "code" ? code.slice(0, 360) : "",
  };
}

export async function projectsFor(userId: string, query: URLSearchParams) {
  const wanted = query.get("item");
  if (wanted) {
    const item = await entryOf(userId, wanted);
    const at = Number(query.get("version") ?? item.versions.length - 1);
    const version = item.versions[Number.isInteger(at) ? at : -1] ?? mobileError(404, "Версия не найдена");
    return { ...shortOf(item), version: item.versions.indexOf(version), history: item.versions.map((row) => row.at), code: item.kind === "file" ? "" : version.code };
  }
  const { listForge } = await import("@/lib/social/forge-store.server");
  const { openForgeRuns } = await import("@/lib/social/forge-runs.server");
  const offset = Math.max(0, Math.floor(Number(query.get("offset")) || 0));
  const [forge, runs] = await Promise.all([listForge(userId, offset), openForgeRuns(userId)]);
  const steps = new Map(runs.map((run) => [run.project, run]));
  const projects = forge.rows.map((row) => {
    const run = steps.get(row.id);
    return { id: row.id, name: cleanName(row.name), at: new Date(row.date).getTime() || 0, live: Boolean(run), failed: !run && row.status === "failed", step: run ? Math.min(run.steps, run.step + 1) : 0, steps: run?.steps ?? 0 };
  });
  // While something is being built only the progress is asked for, every few seconds.
  if (query.get("part") === "forge") return { projects, more: forge.more };
  const [live, saved] = await Promise.all([madeIn(userId), savedOf(userId)]);
  const entries = merge(live, saved), alive = new Set(projects.map((row) => row.id));
  const faces = new Map(entries.flatMap((item) => { const id = forgeProjectOf(item.key); return id ? [[id, item] as const] : []; }));
  return {
    projects: projects.map((row) => { const face = faces.get(row.id); return face ? { ...row, item: shortOf(face) } : row; }), more: forge.more,
    items: entries.filter((item) => !alive.has(forgeProjectOf(item.key) ?? "")).slice(0, 400).map(shortOf),
  };
}

async function forge(userId: string, id: unknown) {
  const { isPremium } = await import("@/lib/social/premium");
  if (!await isPremium(userId)) return mobileError(403, "Для Forge нужен VVVion Premium");
  const store = await import("@/lib/social/forge-store.server");
  const project = typeof id === "string" && DISK_ID.test(id) ? id : "";
  const row = project ? await store.openForge(userId, project) : null;
  if (project && !row) return mobileError(404, "Проект не найден");
  return { store, id: project, version: row?.version ?? "", book: row ? store.readForgeBook(row.body) : null };
}
const kept = (saved: { op: string; id?: string }) => (saved.op === "saved" ? { ok: true, id: saved.id } : mobileError(409, saved.op === "full" ? "На Диске нет места" : "Проект сейчас меняется. Попробуйте позже"));

/** What is made in a chat gets its own place before it can be named or published. */
async function keep(userId: string, item: Entry): Promise<string> {
  if (item.savedId && !item.auto) return item.savedId;
  const { keepArtifact } = await import("@/lib/social/kept-artifacts.server");
  if (!await keepArtifact(userId, { key: item.key, title: item.title, kind: item.kind, lang: item.lang, chatId: item.chatId, versions: item.versions, auto: false })) return mobileError(409, "В Проектах закончилось место. Уберите ненужное и попробуйте снова");
  return (await savedOf(userId, item.key))[0]?.savedId ?? mobileError(404, "Проект не найден");
}

export async function projectsAct(userId: string, body: Record<string, unknown>) {
  return said(async () => {
    const sql = await getSql();
    const title = word(body.title, 80).replace(/[«»\s]+/g, " ").trim();
    switch (word(body.action, 30)) {
      case "forge-rename": {
        const { store, id, version, book } = await forge(userId, body.id);
        if (!book || !title) return mobileError(400, "Введите название");
        return kept(await store.saveForge(userId, { id, version, body: JSON.stringify(store.readForgeBook(JSON.stringify({ ...book, name: title }))) }));
      }
      case "forge-copy": {
        const { store, book } = await forge(userId, body.id);
        if (!book) return mobileError(404, "Проект не найден");
        return kept(await store.saveForge(userId, { id: "", version: "", body: JSON.stringify({ ...book, name: `${book.name.slice(0, 44)} (2)` }) }));
      }
      case "forge-drop": {
        const id = word(body.id, 80);
        if (!DISK_ID.test(id)) return mobileError(404, "Проект не найден");
        await (await import("@/lib/social/forge-runs.server")).stopForgeRuns(userId, id);
        return await (await import("@/lib/social/forge-store.server")).dropForge(userId, id) ? { ok: true } : mobileError(404, "Проект не найден");
      }
      // A page from the chat goes on as a project with files, history and steps on the server.
      case "forge-grow": {
        const item = await entryOf(userId, word(body.key, KEY_MAX)), code = item.versions.at(-1)?.code ?? "";
        if (item.kind !== "html" && item.kind !== "svg") return mobileError(400, "В Forge продолжаются страницы и графика");
        if (code.length > MAX_FORGE_FILE) return mobileError(400, "Страница слишком большая для Forge: до 24 000 знаков");
        const { store } = await forge(userId, "");
        return kept(await store.saveForge(userId, { id: "", version: "", body: JSON.stringify(store.readForgeBook(JSON.stringify({ name: item.title, files: [{ path: item.kind === "svg" ? "picture.svg" : "index.html", content: code }], history: [] }))) }));
      }
      case "keep": await keep(userId, await entryOf(userId, word(body.key, KEY_MAX))); return { ok: true };
      case "rename": {
        if (!title) return mobileError(400, "Введите название");
        const item = await entryOf(userId, word(body.key, KEY_MAX));
        const id = item.savedId ?? await keep(userId, item);
        await sql`update saved_artifacts set title = ${title} where id = ${id} and user_id = ${userId}`;
        return { ok: true };
      }
      case "drop": {
        const id = (await savedOf(userId, word(body.key, KEY_MAX)))[0]?.savedId;
        if (!id || !SAVED.test(id)) return mobileError(404, "Проект не найден");
        await sql`delete from saved_artifacts where id = ${id} and user_id = ${userId}`;
        return { ok: true };
      }
      case "share": {
        const item = body.key ? await entryOf(userId, word(body.key, KEY_MAX)) : await entryIn(userId, word(body.chatId, 80), typeof body.code === "string" ? body.code : "");
        if (item.kind === "file") return mobileError(400, "Файлом можно поделиться напрямую");
        const id = item.savedId ?? await keep(userId, item);
        const { randomBytes } = await import("node:crypto");
        const [row] = await sql<{ token: string }>`insert into project_links (token, artifact_id, user_id)
          select ${randomBytes(15).toString("base64url")}, id, user_id from saved_artifacts where id = ${id} and user_id = ${userId}
          on conflict (artifact_id) do update set artifact_id = excluded.artifact_id returning token`;
        return row ? { url: `${SITE_URL}/w/${row.token}` } : mobileError(404, "Проект не найден");
      }
      case "unshare": await sql`delete from project_links where user_id = ${userId} and artifact_id in (select id from saved_artifacts where user_id = ${userId} and source_key = ${word(body.key, KEY_MAX)})`; return { ok: true };
      // The words for the model and, when the chat is gone, the content itself.
      case "revise": {
        const item = await entryOf(userId, word(body.key, KEY_MAX)), wish = word(body.wish, 2_000);
        if (!wish) return mobileError(400, "Напишите, что изменить");
        const [chat] = item.chatId ? await sql`select 1 from saved_chats where id = ${item.chatId} and user_id = ${userId}` : [];
        return { text: revisePrompt(item.title, wish), chatId: chat ? item.chatId : "", ...(chat ? {} : { file: { name: artifactFileName(item), text: item.versions.at(-1)?.code ?? "" } }) };
      }
      default: return mobileError(400, "Действие не найдено");
    }
  });
}
