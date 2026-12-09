import { createHmac, timingSafeEqual } from "node:crypto";
import { auth } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { assertActive } from "./access";
import { circleStoryRequestOriginOk, streamCircleStoryMedia } from "./circle-stories.server";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^([1-9][0-9]{0,14})\.([A-Za-z0-9_-]{43})$/;
const HEADERS = {
  "cache-control": "private, no-store, no-transform",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
};
const activeStory = `s.storage <> 'pending' and s.expires_at > clock_timestamp()
  and not exists(select 1 from members m where m.user_id=s.author_id and m.banned_at is not null)
  and not exists(select 1 from account_limits a where a.user_id=s.author_id and a.suspended_until > clock_timestamp())`;
const guestPredicate = `${activeStory} and clock_timestamp() < to_timestamp($1::double precision / 1000)`;

function reply(request: Request, value: unknown, status = 200) {
  return request.method === "HEAD"
    ? new Response(null, { status, headers: { ...HEADERS, "content-type": "application/json" } })
    : Response.json(value, { status, headers: HEADERS });
}

const missing = (request: Request) =>
  reply(request, { state: "unavailable", code: "story_unavailable" }, 404);

// Derive a distinct signing key from the process/app auth secret. This token
// is not a session, should never be logged, and grants only one story read.
async function sign(id: string, expiry: string) {
  const { secret } = await auth.$context;
  const key = createHmac("sha256", secret).update("vvvion/circle/public-story/v1").digest();
  return createHmac("sha256", key).update(`${id}\n${expiry}`).digest("base64url");
}

async function verifiedExpiry(id: string, token: string) {
  if (token.length > 59) return null;
  const parts = TOKEN.exec(token);
  if (!parts) return null;
  const [_, expiry, signature] = parts;
  const expected = await sign(id, expiry);
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? Number(expiry) : null;
}

async function mint(request: Request, id: string) {
  if (!circleStoryRequestOriginOk(request)) return reply(request, { code: "wrong_origin" }, 403);
  if (!ID.test(id)) return missing(request);
  const user = (await auth.api.getSession({ headers: request.headers }))?.user;
  if (!user) return reply(request, { code: "auth_required" }, 401);
  try {
    await assertActive(user.id);
  } catch {
    return reply(request, { code: "forbidden" }, 403);
  }
  const sql = await getSql();
  const [row] = await sql.query<{ expires_at: string | Date }>(
    `select s.expires_at from circle_stories s where s.author_id=$1 and s.id=$2 and ${activeStory}`,
    [user.id, id],
  );
  if (!row) return missing(request);
  const expiry = new Date(row.expires_at);
  const timestamp = String(expiry.getTime());
  const signature = await sign(id, timestamp);
  if (expiry.getTime() <= Date.now()) return missing(request);
  return reply(request, { token: `${timestamp}.${signature}`, expiresAt: expiry.toISOString() });
}

type StoryRow = {
  id: string;
  author_id: string;
  name: string | null;
  mime: string;
  created_at: Date | string;
  expires_at: Date | string;
};

async function guestRead(request: Request, id: string) {
  if (!ID.test(id)) return missing(request);
  const params = new URL(request.url).searchParams;
  const view = params.get("view") ?? "meta";
  if (view !== "meta" && view !== "media") return missing(request);
  const expiry = await verifiedExpiry(id, params.get("token") ?? "");
  if (expiry === null) return missing(request);
  if (expiry <= Date.now())
    return view === "media" ? missing(request) : reply(request, { state: "expired" });

  if (view === "media") {
    const response = await streamCircleStoryMedia(request, id, {
      predicate: guestPredicate,
      subject: expiry,
    });
    if (response.status === 404) return missing(request);
    // Forward range headers and body/abort signal as returned by the common streamer.
    response.headers.set("referrer-policy", HEADERS["referrer-policy"]);
    return response;
  }

  const sql = await getSql();
  const [row] = await sql.query<StoryRow>(
    `select s.id,s.author_id,u.name,s.mime,s.created_at,s.expires_at
      from circle_stories s join "user" u on u.id=s.author_id
      where s.id=$2 and ${guestPredicate}`,
    [expiry, id],
  );
  if (!row) return missing(request);
  // Deliberately do not expose stored provider avatars or viewer information.
  return reply(request, {
    state: "available",
    story: {
      id: row.id,
      author: { id: row.author_id, name: row.name || "Участник", image: null },
      kind: row.mime.startsWith("image/") ? "photo" : "video",
      createdAt: new Date(row.created_at).toISOString(),
      expiresAt: new Date(Math.min(expiry, new Date(row.expires_at).getTime())).toISOString(),
      seen: false,
    },
  });
}

export async function circleStoryPublicShare(request: Request, id: string) {
  try {
    if (request.method === "POST") return await mint(request, id);
    if (request.method === "GET" || request.method === "HEAD") return await guestRead(request, id);
    return reply(request, { code: "method_not_allowed" }, 405);
  } catch {
    return reply(request, { code: "temporarily_unavailable" }, 503);
  }
}
