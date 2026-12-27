import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertActive, loadAccess } from "@/lib/social/access";
import type { ArtifactKind, ArtifactVersion } from "@/lib/artifacts";

export type SharedProject = { title: string; kind: Exclude<ArtifactKind, "file">; lang: string; code: string };
const artifactId = (value: unknown) => { if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) throw new Error("Проект не найден"); return value; };

export const peekProjectLink = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator(artifactId).handler(async ({ context, data }): Promise<string | null> => {
  const sql = await getSql();
  const [row] = await sql<{ token: string }>`select token from project_links where artifact_id = ${data} and user_id = ${context.userId}`;
  return row?.token ?? null;
});

export const shareProject = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(artifactId).handler(async ({ context, data }): Promise<{ token: string }> => {
  await assertActive(context.userId);
  const { randomBytes } = await import("node:crypto");
  const sql = await getSql();
  const [row] = await sql<{ token: string }>`insert into project_links (token, artifact_id, user_id)
    select ${randomBytes(15).toString("base64url")}, id, user_id from saved_artifacts where id = ${data} and user_id = ${context.userId} and kind <> 'file'
    on conflict (artifact_id) do update set artifact_id = excluded.artifact_id returning token`;
  if (!row) throw new Error("Проект не найден");
  return row;
});

export const dropProjectLink = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(artifactId).handler(async ({ context, data }) => {
  const sql = await getSql();
  await sql`delete from project_links where artifact_id = ${data} and user_id = ${context.userId}`;
  return { ok: true };
});

/** For anyone who has the link. Nothing about the author is given away. */
export const readSharedProject = createServerFn({ method: "GET" }).validator((value: unknown) => (typeof value === "string" && /^[\w-]{16,40}$/.test(value) ? value : "")).handler(async ({ data }): Promise<SharedProject | null> => {
  if (!data) return null;
  const sql = await getSql();
  const [row] = await sql<{ user_id: string; title: string; kind: SharedProject["kind"]; lang: string; versions: string }>`
    select a.user_id, a.title, a.kind, a.lang, a.versions from project_links l join saved_artifacts a on a.id = l.artifact_id where l.token = ${data} and a.kind <> 'file'`;
  if (!row || (await loadAccess(row.user_id)).banned) return null;
  const code = (JSON.parse(row.versions) as ArtifactVersion[]).at(-1)?.code;
  return code ? { title: row.title, kind: row.kind, lang: row.lang, code } : null;
});
