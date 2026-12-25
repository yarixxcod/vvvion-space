import { withTransaction } from "@/lib/db";
import type { ArtifactFile, ArtifactKind, ArtifactVersion } from "@/lib/artifacts";

export const MAX_ARTIFACTS = 400;
const MAX_VERSIONS = 30;
const MAX_CHARS = 600_000;
/** What was kept without being asked takes less room. */
const MAX_AUTO_CHARS = 240_000;

export type Keep = {
  key: string; title: string; kind: ArtifactKind; lang: string; chatId: string; versions: ArtifactVersion[];
  auto: boolean;
  /** Add to the earlier versions instead of replacing them; the same messageId is the same version, refreshed. */
  append?: boolean;
  /** The name follows its source, as a project does. */
  rename?: boolean;
};

export const cleanTitle = (value: string) => value.replace(/[«»\s]+/g, " ").trim().slice(0, 80);

/** The newest versions win when a long history does not fit. */
export function fitVersions(versions: ArtifactVersion[], auto: boolean): ArtifactVersion[] {
  let room = auto ? MAX_AUTO_CHARS : MAX_CHARS;
  const out: ArtifactVersion[] = [];
  for (const item of versions.slice(-MAX_VERSIONS).reverse()) {
    room -= item.code.length;
    if (room < 0) break;
    out.unshift(item);
  }
  return out;
}

/** False: there is no room, or the content is too large. Nothing the person kept by hand is ever pushed out. */
export async function keepArtifact(userId: string, item: Keep): Promise<boolean> {
  return withTransaction(async (tx) => {
    await tx`select id from "user" where id = ${userId} for update`;
    const [before] = await tx<{ versions: string; auto: boolean }>`
      select versions, auto from saved_artifacts where user_id = ${userId} and source_key = ${item.key}`;
    let versions = item.versions;
    if (item.append && before) {
      const old = JSON.parse(before.versions) as ArtifactVersion[];
      const next = item.versions.at(-1)!;
      const last = old.at(-1);
      if (last?.code === next.code) versions = old;
      else versions = last && last.messageId === next.messageId ? [...old.slice(0, -1), next] : [...old, next];
    }
    const auto = item.auto && before?.auto !== false;
    versions = fitVersions(versions, auto);
    if (!versions.length) return false;
    if (!before) {
      const [count] = await tx<{ n: number }>`select count(*)::int as n from saved_artifacts where user_id = ${userId}`;
      if (count.n >= MAX_ARTIFACTS) {
        const gone = await tx<{ id: string }>`delete from saved_artifacts where id in (
          select id from saved_artifacts where user_id = ${userId} and auto order by updated_at limit ${count.n - MAX_ARTIFACTS + 1}) returning id`;
        if (count.n - gone.length >= MAX_ARTIFACTS) return false;
      }
    }
    const title = cleanTitle(item.title) || "Артефакт";
    // A name the owner gave earlier stays; only the content is refreshed.
    await tx`insert into saved_artifacts (id, user_id, source_key, title, kind, lang, chat_id, versions, auto)
      values (${crypto.randomUUID()}, ${userId}, ${item.key}, ${title}, ${item.kind}, ${item.lang}, ${item.chatId}, ${JSON.stringify(versions)}, ${auto})
      on conflict (user_id, source_key) do update set versions = excluded.versions, kind = excluded.kind, lang = excluded.lang,
        auto = excluded.auto, title = case when ${item.rename === true} then excluded.title else saved_artifacts.title end, updated_at = now()`;
    return true;
  });
}

const FILE = /\.(pdf|docx|pptx|xlsx|html?)$/i;

/** Finished files the agent put on the Disk. A shelf that is full or unavailable never spoils the job itself. */
export async function keepAgentFiles(userId: string, files: readonly Record<string, unknown>[]): Promise<void> {
  const ready = files.filter((file) => file.saved === true && typeof file.id === "string" && typeof file.name === "string" && typeof file.url === "string");
  // A site is one thing, whatever number of pages, styles and scripts it is made of.
  const pages = ready.filter((file) => /\.html?$/i.test(String(file.name)));
  const page = pages.find((file) => /^index\.html?$/i.test(String(file.name))) ?? pages[0];
  for (const file of ready) {
    const name = String(file.name);
    if (!FILE.test(name) || (pages.includes(file) && file !== page)) continue;
    const body: ArtifactFile = { url: String(file.url), name, bytes: Number(file.bytes) || 0 };
    await keepArtifact(userId, {
      key: `file:${String(file.id)}`, title: name, kind: "file", lang: name.split(".").pop()!.toLowerCase(), chatId: "", auto: true,
      versions: [{ messageId: "", at: Date.now(), code: JSON.stringify(body) }],
    }).catch((error) => console.error("[artifacts]", error instanceof Error ? error.message : "error"));
  }
}
