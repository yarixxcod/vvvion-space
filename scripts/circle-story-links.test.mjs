import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.VITE_AUTH_ENABLED = "true";
process.env.BETTER_AUTH_URL = "http://localhost:8080";

const origin = "http://localhost:8080";
const base = origin + "/api/circle/stories";
const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { purgeExpiredCircleStories } = await vite.ssrLoadModule(
    "/src/lib/social/circle-stories.server.ts",
  );
  const { readCircleStoryStatus, replyToCircleStory } = await vite.ssrLoadModule(
    "/src/lib/social/circle-story-links.server.ts",
  );
  const { mirrorContext } = await vite.ssrLoadModule("/src/lib/mirror-identity.server.ts");
  const context = await auth.$context;
  async function actor(name) {
    const { id } = await context.internalAdapter.createUser({
      name,
      email: `${name.toLowerCase()}@story-links.example.test`,
      emailVerified: true,
    });
    const { token } = await context.internalAdapter.createSession(id);
    return { id, token };
  }
  const author = await actor("Author");
  const viewer = await actor("Viewer");
  const other = await actor("Other");
  const sql = await getSql();
  const id = randomUUID();
  const pending = randomUUID();
  await sql`insert into circle_stories(id,author_id,mime,byte_size,storage)
    values (${id},${author.id},'image/png',8,'db'),(${pending},${author.id},'image/png',8,'pending')`;

  const req = (member, story, action, body, extra = {}) => {
    const headers = new Headers(member ? { authorization: "Bearer " + member.token } : {});
    if (action === "reply") {
      headers.set("origin", origin);
      headers.set("content-type", "application/json");
    }
    for (const [k, v] of Object.entries(extra)) {
      if (v === null) headers.delete(k);
      else headers.set(k, v);
    }
    return new Request(base + "/" + story + "/" + action, {
      method: action === "reply" ? "POST" : "GET",
      headers,
      body,
      ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
    });
  };
  const read = (member, story = id, extra) =>
    readCircleStoryStatus(req(member, story, "status", undefined, extra), story);
  const replyRaw = (member, body, story = id, extra) =>
    replyToCircleStory(req(member, story, "reply", body, extra), story);
  const reply = (member, body, story = id, extra) =>
    replyRaw(member, JSON.stringify({ body }), story, extra);
  const count = async () => Number((await sql`select count(*) as n from room_messages`)[0].n);

  assert.equal((await read(null)).status, 401);
  assert.equal((await read(null, randomUUID())).status, 401);
  assert.equal((await read(viewer, pending)).status, 404);
  assert.equal((await read(viewer, id, { "sec-fetch-site": "cross-site" })).status, 403);
  const status = await read(viewer);
  assert.equal(status.headers.get("cache-control"), "private, no-store, no-transform");
  const { state, story, viewerId } = await status.json();
  assert.equal(state, "available");
  assert.equal(story.id, id);
  assert.equal(story.author.id, author.id);
  assert.equal(story.kind, "photo");
  assert.equal(story.seen, false);
  assert.equal(viewerId, viewer.id);

  assert.equal((await reply(null, "Guest")).status, 401);
  assert.equal((await reply(author, "My story")).status, 403);
  assert.equal((await reply(viewer, "Not friends")).status, 403);
  assert.equal(await count(), 0);
  await sql`insert into friend_links(from_id,to_id,status) values (${author.id},${viewer.id},'accepted')`;
  const key = [author.id, viewer.id].sort().join("|");
  const existingRoom = randomUUID();
  await sql`insert into rooms(id,kind,dm_key,created_by) values (${existingRoom},'dm',${key},${author.id})`;
  assert.equal(
    (await reply(viewer, "Cross-site", id, { origin: "https://unrelated.invalid" })).status,
    403,
  );
  assert.equal((await reply(viewer, "No origin", id, { origin: null })).status, 403);
  assert.equal((await reply(viewer, "SVG", id, { "content-type": "image/svg+xml" })).status, 400);
  assert.equal((await reply(viewer, "\u0000 \n ")).status, 400);
  assert.equal((await reply(viewer, "X".repeat(3901))).status, 400);
  assert.equal((await replyRaw(viewer, "[malformed-json")).status, 400);
  const huge = new ReadableStream({
    start(stream) {
      stream.enqueue(new Uint8Array(24_001));
      stream.close();
    },
  });
  assert.equal((await replyRaw(viewer, huge)).status, 400);

  const sent = await mirrorContext.run(
    { host: "rus.vvvion.space", ip: "192.0.2.8", country: "RU" },
    () => reply(viewer, `  Nice!\r\n⟦post:${id}⟧  `, id, { origin: "https://rus.vvvion.space" }),
  );
  assert.equal(sent.status, 201, await sent.clone().text());
  const { roomId, messageId } = await sent.json();
  assert.equal(roomId, existingRoom);
  const [row] =
    await sql`select user_id,body from room_messages where id=${messageId} and room_id=${roomId}`;
  assert.equal(row.user_id, viewer.id);
  assert.equal(row.body, `Nice!\n[post:${id}]\n\nhttps://vvvion.space/?place=chat&story=${id}`);
  const members = await sql`select user_id from room_members where room_id=${roomId}`;
  assert.deepEqual(members.map(({ user_id }) => user_id).sort(), [author.id, viewer.id].sort());
  const noThirdParty = await reply(other, "No third-party reply");
  assert.equal(noThirdParty.status, 403);

  await sql`insert into circle_blocks(blocker_id,blocked_id) values (${author.id},${viewer.id})`;
  const denied = await read(viewer);
  assert.equal(denied.status, 404);
  assert.deepEqual(await denied.json(), { state: "unavailable", code: "story_unavailable" });
  assert.equal((await reply(viewer, "Blocked")).status, 404);
  await sql`delete from circle_blocks where blocker_id=${author.id} and blocked_id=${viewer.id}`;

  await sql`update circle_stories set created_at=now()-interval '26 hours',expires_at=now()-interval '2 hours' where id=${id}`;
  assert.equal((await read(null)).status, 401);
  assert.equal((await reply(viewer, "Expired")).status, 404);
  await purgeExpiredCircleStories();
  assert.equal((await sql`select 1 from circle_stories where id=${id}`).length, 0);
  assert.deepEqual(await (await read(viewer)).json(), {
    state: "unavailable",
    code: "story_unavailable",
  });
  assert.equal((await read(null)).status, 401);
  assert.equal((await reply(viewer, "Expired and purged")).status, 404);
  assert.equal(await count(), 1);
  assert.equal(
    (await sql`select body from room_messages where id=${messageId}`)[0].body,
    `Nice!\n[post:${id}]`,
  );
  assert.equal((await sql`select 1 from circle_story_reply_refs where story_id=${id}`).length, 0);
  assert.equal((await sql`select 1 from circle_story_expiry where id=${id}`).length, 0);
  console.log(
    "Story links verify auth, expiry without tombstones and friend-only replies in the existing private DM.",
  );
} finally {
  await vite.close();
}
