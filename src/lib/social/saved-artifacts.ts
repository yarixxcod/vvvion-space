import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import type { Artifact, ArtifactKind, ArtifactVersion } from "@/lib/artifacts";

const MAX_CHARS = 600_000;
const MAX_ITEMS = 400;
const KINDS: readonly ArtifactKind[] = ["html", "svg", "document", "code", "file"];
export type SavedArtifact = Artifact & { savedId: string; auto: boolean };
type SaveInput = Pick<Artifact, "key" | "title" | "kind" | "lang" | "chatId" | "versions"> & { auto: boolean };

function idOf(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) throw new Error("Артефакт не найден");
  return value;
}

function titleOf(value: unknown): string {
  const title = typeof value === "string" ? value.replace(/[«»\s]+/g, " ").trim().slice(0, 80) : "";
  if (!title) throw new Error("Введите название");
  return title;
}

function saveInput(value: unknown): SaveInput {
  if (!value || typeof value !== "object") throw new Error("Некорректный артефакт");
  const raw = value as Record<string, unknown>;
  // Files are kept by the server itself, next to the act of saving them.
  const kind = KINDS.find((item) => item === raw.kind && item !== "file");
  const key = typeof raw.key === "string" && !/^(?:file|forge):/.test(raw.key) ? raw.key.slice(0, 300) : "";
  if (!kind || !key || !Array.isArray(raw.versions)) throw new Error("Некорректный артефакт");
  let room = MAX_CHARS;
  const versions: ArtifactVersion[] = [];
  // The newest versions win when a long history does not fit.
  for (const item of (raw.versions as ArtifactVersion[]).slice(-30).reverse()) {
    if (typeof item?.code !== "string" || !item.code) throw new Error("Некорректный артефакт");
    room -= item.code.length;
    if (room < 0) break;
    versions.unshift({ code: item.code, at: Number(item.at) || Date.now(), messageId: String(item.messageId ?? "").slice(0, 80) });
  }
  if (!versions.length) throw new Error("Артефакт слишком большой для сохранения");
  return {
    kind, key, versions, title: titleOf(raw.title), auto: raw.auto === true,
    lang: typeof raw.lang === "string" ? raw.lang.slice(0, 30) : "",
    chatId: typeof raw.chatId === "string" && /^[\w-]{0,80}$/.test(raw.chatId) ? raw.chatId : "",
  };
}

export const listSavedArtifacts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<SavedArtifact[]> => {
    const sql = await getSql();
    const rows = await sql<{ id: string; source_key: string; title: string; kind: ArtifactKind; lang: string; chat_id: string; versions: string; updated_at: string; auto: boolean }>`
      select id, source_key, title, kind, lang, chat_id, versions, auto, updated_at::text as updated_at
      from saved_artifacts where user_id = ${context.userId} order by updated_at desc limit ${MAX_ITEMS}`;
    return rows.map((row) => ({
      savedId: row.id, auto: row.auto, key: row.source_key, title: row.title, kind: row.kind, lang: row.lang, chatId: row.chat_id, chatTitle: "",
      updatedAt: new Date(row.updated_at).getTime() || 0, versions: JSON.parse(row.versions) as ArtifactVersion[],
    }));
  });

export const saveArtifact = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(saveInput)
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { keepArtifact } = await import("@/lib/social/kept-artifacts.server");
    const kept = await keepArtifact(context.userId, data);
    // What is kept by itself must not bother anyone when it does not fit.
    if (!kept && !data.auto) throw new Error("В Проектах закончилось место. Уберите ненужное и попробуйте снова.");
    return { ok: true };
  });

export const renameSavedArtifact = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => {
    const raw = (value ?? {}) as Record<string, unknown>;
    return { id: idOf(raw.id), title: titleOf(raw.title) };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`update saved_artifacts set title = ${data.title} where id = ${data.id} and user_id = ${context.userId}`;
    return { ok: true };
  });

export const deleteSavedArtifact = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idOf)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from saved_artifacts where id = ${data} and user_id = ${context.userId}`;
    return { ok: true };
  });
