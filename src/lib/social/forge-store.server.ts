import { getSql, withTransaction } from "@/lib/db";
import { DISK_BASE, newId } from "@/lib/social/disk";
import { PREMIUM_DISK } from "@/lib/social/premium";
import { forgeArtifact, readForgeFiles, type ForgeFile } from "@/lib/forge-project";

/** Projects of Forge are ordinary files on the Disk of the person. */
export const FORGE_MIME = "application/vnd.vvvion.forge+json";
export type ForgeBook = { version: 1; name: string; files: ForgeFile[]; history: { task: string; summary: string }[] };
export type ForgeSaved = { op: "saved"; id: string; version: string } | { op: "full" } | { op: "conflict" };

/** The only shape a project may have; anything else is refused. */
export function readForgeBook(body: string): ForgeBook {
  const raw = JSON.parse(body) as { files?: unknown; name?: unknown; history?: unknown } | null;
  const files = readForgeFiles(raw?.files);
  if (!raw || !files || typeof raw.name !== "string" || !Array.isArray(raw.history)) throw new Error("Invalid project");
  const name = raw.name.replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 50) || "Forge";
  const history = raw.history.slice(-20).map((item: { task: string; summary: string }) => {
    if (typeof item?.task !== "string" || typeof item.summary !== "string") throw new Error("Invalid history");
    return { task: item.task.slice(0, 2_000), summary: item.summary.slice(0, 2_000) };
  });
  return { version: 1, name, files, history };
}

export async function listForge(userId: string, offset: number) {
  const sql = await getSql();
  const rows = await sql<{ id: string; name: string; bytes: number; date: string; status: string | null }>`
    select f.id, f.name, f.bytes, f.created_at::text as date,
      (select r.status from forge_runs r where r.project_id = f.id order by r.created_at desc limit 1) as status
    from disk_files f where f.user_id = ${userId} and f.mime = ${FORGE_MIME} and f.kind = 'file'
    order by f.created_at desc, f.id limit 31 offset ${offset}`;
  return { rows: rows.slice(0, 30), more: rows.length > 30 };
}

export async function openForge(userId: string, id: string): Promise<{ body: string; version: string } | null> {
  const sql = await getSql();
  const [row] = await sql<{ data: string; version: string }>`
    select data, md5(data) as version from disk_files
    where user_id = ${userId} and id = ${id} and mime = ${FORGE_MIME} and kind = 'file' and bytes <= 720000 and length(data) <= 960000`;
  return row ? { body: JSON.stringify(readForgeBook(Buffer.from(row.data, "base64").toString("utf8"))), version: row.version } : null;
}

export async function saveForge(userId: string, input: { id: string; version: string; body: string }): Promise<ForgeSaved> {
  const encoded = Buffer.from(input.body);
  const bytes = encoded.byteLength;
  const source = encoded.toString("base64");
  const filename = (JSON.parse(input.body) as ForgeBook).name + ".forge.json";
  const result = await withTransaction<ForgeSaved>(async (tx) => {
    await tx`insert into disk_accounts(user_id,bonus_bytes) values(${userId},0) on conflict do nothing`;
    const [account] = await tx<{ bonus_bytes: number }>`select bonus_bytes from disk_accounts where user_id=${userId} for update`;
    const [usage] = await tx<{ used: string }>`select (disk_used(${userId}) - coalesce((select bytes from disk_files where user_id=${userId} and id=${input.id}),0))::text as used`;
    if (Number(usage.used) + bytes > DISK_BASE + PREMIUM_DISK + Number(account.bonus_bytes)) return { op: "full" };
    const [row] = input.id
      ? await tx<{ id: string; version: string }>`
        update disk_files set data=${source},bytes=${bytes},name=${filename},created_at=now()
        where user_id=${userId} and id=${input.id} and mime=${FORGE_MIME} and kind='file' and md5(data)=${input.version}
        returning id,md5(data) as version`
      : await tx<{ id: string; version: string }>`
        insert into disk_files(id,user_id,name,mime,bytes,kind,data)
        values(${newId()},${userId},${filename},${FORGE_MIME},${bytes},'file',${source})
        returning id,md5(data) as version`;
    return row ? { op: "saved", id: row.id, version: row.version } : { op: "conflict" };
  });
  if (result.op === "saved") await shelve(userId, result.id, input.body);
  return result;
}

/** Every project is also an artifact: a new version for each answer of the model, edits by hand refresh the last one. */
async function shelve(user: string, id: string, body: string) {
  try {
    const project = JSON.parse(body) as ForgeBook;
    const made = forgeArtifact(project.files);
    if (!made?.code.trim()) return;
    const [{ keepArtifact }, { createHash }] = await Promise.all([import("@/lib/social/kept-artifacts.server"), import("node:crypto")]);
    const turn = project.history.at(-1);
    const version = createHash("sha256").update(JSON.stringify([project.history.length, turn ?? null])).digest("hex").slice(0, 24);
    await keepArtifact(user, { key: `forge:${id}`, title: project.name, kind: made.kind, lang: made.lang, chatId: "", auto: true, append: true, rename: true,
      versions: [{ messageId: version, at: Date.now(), code: made.code }] });
  } catch (error) { console.error("[artifacts]", error instanceof Error ? error.message : "error"); }
}

/** The project, its versions on the shelf and its unfinished work go together. */
export async function dropForge(userId: string, id: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    const gone = await tx<{ id: string }>`delete from disk_files where user_id = ${userId} and id = ${id} and mime = ${FORGE_MIME} returning id`;
    if (!gone.length) return false;
    await tx`delete from saved_artifacts where user_id = ${userId} and source_key = ${`forge:${id}`}`;
    await tx`delete from forge_runs where user_id = ${userId} and project_id = ${id}`;
    return true;
  });
}
