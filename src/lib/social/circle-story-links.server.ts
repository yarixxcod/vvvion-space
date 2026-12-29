import { randomUUID } from "node:crypto";
import { auth } from "@/lib/auth/server";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { roomScope, sealerFor } from "@/lib/seal/seal.server";
import { MAIN_ORIGIN } from "@/lib/site-hosts";
import { assertActive } from "./access";
import { openCircleDmLocked, notifyCircleMessage } from "./messenger";
import { lockCircleSend, lockCirclePair } from "./circle-send-policy.server";
import {
  circleStoryAvatar,
  circleStoryRequestOriginOk,
  circleStoryVisibleSql,
} from "./circle-stories.server";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEADERS = {
  "cache-control": "private, no-store, no-transform",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
};
const MAX_JSON_BYTES = 24_000;

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: HEADERS });
}
const unavailable = () => json({ state: "unavailable", code: "story_unavailable" }, 404);

type StoryRow = {
  id: string;
  author_id: string;
  name: string | null;
  image: string | null;
  mime: string;
  created_at: string | Date;
  expires_at: string | Date;
  seen: boolean;
};

/** A permalink isn't a bearer credential; it never changes media permissions. */
export async function readCircleStoryStatus(request: Request, storyId: string) {
  if (!circleStoryRequestOriginOk(request)) return json({ code: "wrong_origin" }, 403);
  if (!ID.test(storyId)) return unavailable();
  try {
    const sql = await getSql();
    const user = (await auth.api.getSession({ headers: request.headers }))?.user;
    if (user) {
      try {
        await assertActive(user.id);
      } catch {
        return unavailable();
      }
      const [row] = await sql.query<StoryRow>(
        `select s.id,s.author_id,u.name,u.image,s.mime,s.created_at,s.expires_at,
          (s.author_id=$1 or exists(select 1 from circle_story_views v where v.story_id=s.id and v.viewer_id=$1)) as seen
        from circle_stories s join "user" u on u.id=s.author_id
        where s.id=$2 and ${circleStoryVisibleSql}`,
        [user.id, storyId],
      );
      if (row)
        return json({
          state: "available",
          viewerId: user.id,
          story: {
            id: row.id,
            author: {
              id: row.author_id,
              name: row.name || "Участник",
              image: circleStoryAvatar(row.image),
            },
            kind: row.mime.startsWith("image/") ? "photo" : "video",
            createdAt: new Date(row.created_at).toISOString(),
            expiresAt: new Date(row.expires_at).toISOString(),
            seen: row.seen,
          },
        });
    }
    // Unknown and active are indistinguishable to signed-out visitors.
    return user ? unavailable() : json({ state: "unavailable", code: "auth_required" }, 401);
  } catch {
    return json({ code: "temporarily_unavailable" }, 503);
  }
}

async function readReply(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return null;
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_JSON_BYTES)) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let used = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => undefined);
  }, 5000);
  try {
    while (true) {
      const read = await reader.read();
      if (read.done) break;
      used += read.value.byteLength;
      if (used > MAX_JSON_BYTES) return null;
      chunks.push(read.value);
    }
    if (timedOut || request.signal.aborted || !used) return null;
    const payload: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (
      typeof payload !== "object" ||
      !payload ||
      !("body" in payload) ||
      typeof payload.body !== "string"
    )
      return null;
    return cleanReply(payload.body);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function cleanReply(raw: string): string | null {
  const body = raw
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex -- Remove invisible control characters from reply text.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    // User-entered reply text must not create app-only attachment markers.
    .replace(/[⟦⟧]/g, (mark) => (mark === "⟦" ? "[" : "]"))
    .trim();
  return body.length >= 1 && body.length <= 3900 ? body : null;
}

class ReplyProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function storyAuthor(sql: Sql, viewerId: string, storyId: string, locked = false) {
  const [row] = await sql.query<{ author_id: string }>(
    `select s.author_id from circle_stories s
      where s.id=$2 and ${circleStoryVisibleSql} and s.expires_at > clock_timestamp()
      ${locked ? "for share of s" : ""}`,
    [viewerId, storyId],
  );
  if (row) return row.author_id;
  throw new ReplyProblem(404, "story_unavailable");
}

/** Replies are new messages in the author's existing friend-only direct chat, never public comments. */
export async function replyToCircleStory(request: Request, storyId: string) {
  if (!circleStoryRequestOriginOk(request)) return json({ code: "wrong_origin" }, 403);
  if (!ID.test(storyId)) return unavailable();
  try {
    const from = (await auth.api.getSession({ headers: request.headers }))?.user?.id;
    if (!from) return json({ code: "auth_required" }, 401);
    try {
      await assertActive(from);
    } catch {
      return json({ code: "story_reply_forbidden" }, 403);
    }
    return await replyToStoryAs(from, storyId, await readReply(request));
  } catch {
    return json({ code: "temporarily_unavailable" }, 503);
  }
}

/** `raw` is what the person wrote; `from` is known and active. */
export async function replyToStoryAs(from: string, storyId: string, raw: string | null) {
  if (!ID.test(storyId)) return unavailable();
  const text = raw === null ? null : cleanReply(raw);
  if (!text) return json({ code: "story_bad_reply" }, 400);
  try {
    const suffix = `\n\n${MAIN_ORIGIN}/?place=chat&story=${storyId}`;
    const body = text + suffix;
    const db = await getSql();
    // The room of the two may not exist yet: its key is made inside, by the same connection.
    const result = await withTransaction(async (sql) => {
      const author = await storyAuthor(sql, from, storyId);
      if (from === author) throw new ReplyProblem(403, "story_reply_forbidden");
      await lockCirclePair(sql, from, author);
      // The same ordering as direct messages: pair, sender, room. Only then
      // hold the story row to prevent deletion between recheck and commit.
      try {
        await lockCircleSend(sql, from);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Слишком много сообщений. Подождите немного."
        ) {
          throw new ReplyProblem(429, "story_reply_rate_limit");
        }
        throw error;
      }
      const room = await openCircleDmLocked(sql, from, author);
      if (!room) throw new ReplyProblem(403, "story_reply_forbidden");
      if (author !== (await storyAuthor(sql, from, storyId, true))) {
        throw new ReplyProblem(404, "story_unavailable");
      }
      const messageId = randomUUID();
      const seal = await sealerFor(roomScope(room.id), sql);
      // Sealed, the words and the link of the story live apart; in the open they stand together, as before.
      const kept = seal.on ? seal.text(messageId, text) : { body, refs: null };
      const [inserted] = await sql<{ created_at: string }>`
        insert into room_messages(id,room_id,user_id,body,refs,created_at)
        select ${messageId},${room.id},${from},${kept.body},${kept.refs}::text[],clock_timestamp()
        from circle_stories s where s.id=${storyId} and s.expires_at > clock_timestamp()
        returning created_at::text as created_at
      `;
      if (!inserted) throw new ReplyProblem(404, "story_unavailable");
      await sql`insert into circle_story_reply_refs(story_id,message_id,suffix) values (${storyId},${messageId},${suffix})`;
      await sql`update rooms set updated_at=greatest(updated_at,${inserted.created_at}::timestamptz) where id=${room.id}`;
      return { roomId: room.id, messageId };
    });
    notifyCircleMessage(db, result.roomId, from, text, "dm", false);
    return json(result, 201);
  } catch (error) {
    return error instanceof ReplyProblem
      ? json({ code: error.code }, error.status)
      : json({ code: "temporarily_unavailable" }, 503);
  }
}
