import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.VITE_AUTH_ENABLED = "true";
process.env.BETTER_AUTH_URL = "http://localhost:8080";

const origin = "http://localhost:8080";
const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { circleStoryPublicShare } = await vite.ssrLoadModule(
    "/src/lib/social/circle-story-public.server.ts",
  );
  const { circleStory } = await vite.ssrLoadModule("/src/lib/social/circle-stories.server.ts");
  const context = await auth.$context;
  async function actor(name) {
    const { id } = await context.internalAdapter.createUser({
      name,
      image: "https://images.example.test/private-looking-avatar",
      email: `${name.toLowerCase()}@story-public.example.test`,
      emailVerified: true,
    });
    const { token } = await context.internalAdapter.createSession(id);
    return { id, token };
  }
  const author = await actor("Author");
  const other = await actor("Other");
  const sql = await getSql();
  const id = randomUUID();
  const second = randomUUID();
  const pending = randomUUID();
  const payload = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  await sql`insert into circle_stories(id,author_id,mime,byte_size,storage)
    values (${id},${author.id},'image/png',8,'db'),(${second},${author.id},'image/png',8,'db'),
    (${pending},${author.id},'image/png',8,'pending')`;
  await sql`insert into circle_story_media(story_id,data) values (${id},${payload})`;
  const endpoint = (story) => `${origin}/api/circle/stories/${story}`;
  const request = (story, suffix, init) => new Request(endpoint(story) + suffix, init);
  const mint = (member, story = id, expectedOrigin = origin) =>
    circleStoryPublicShare(
      request(story, "/share", {
        method: "POST",
        headers: {
          ...(member && { authorization: "Bearer " + member.token }),
          ...(expectedOrigin && { origin: expectedOrigin }),
        },
      }),
      story,
    );
  const get = (token, story = id, options = {}) => {
    const query = new URLSearchParams(token ? { token } : {});
    if (options.media) query.set("view", "media");
    return circleStoryPublicShare(request(story, "/share?" + query, options), story);
  };

  assert.equal((await mint(null)).status, 401);
  assert.equal((await mint(other)).status, 404);
  assert.equal((await mint(author, id, "https://unrelated.example")).status, 403);
  assert.equal((await mint(author, id, null)).status, 403);
  assert.equal((await mint(author, pending)).status, 404);
  const minted = await mint(author);
  assert.equal(minted.status, 200);
  const { token, expiresAt } = await minted.json();
  assert.match(token, /^\d+\.[A-Za-z0-9_-]{43}$/);
  assert.equal(Number(token.split(".")[0]), Date.parse(expiresAt));

  const guest = await get(token);
  assert.equal(guest.status, 200);
  assert.equal(guest.headers.get("cache-control"), "private, no-store, no-transform");
  assert.equal(guest.headers.get("referrer-policy"), "no-referrer");
  assert.equal(guest.headers.get("set-cookie"), null);
  const meta = await guest.json();
  assert.deepEqual(Object.keys(meta).sort(), ["state", "story"]);
  assert.equal(meta.state, "available");
  assert.deepEqual(meta.story.author, { id: author.id, name: "Author", image: null });
  assert.equal(meta.story.expiresAt, expiresAt);
  const noToken = await get(null);
  assert.equal(noToken.status, 404);
  const missing = await noToken.json();
  for (const response of [
    await get(token, second),
    await get(token, randomUUID()),
    await get(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`),
    await get("12." + token.split(".")[1]),
  ]) {
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), missing);
  }

  const media = await get(token, id, { media: true, headers: { range: "bytes=2-4" } });
  assert.equal(media.status, 206);
  assert.equal(media.headers.get("content-range"), "bytes 2-4/8");
  assert.deepEqual(new Uint8Array(await media.arrayBuffer()), new Uint8Array([3, 4, 5]));
  const head = await get(token, id, { media: true, method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "8");
  assert.equal(await head.text(), "");
  assert.equal(
    (await get(token, id, { media: true, headers: { range: "bytes=99-" } })).status,
    416,
  );
  assert.equal((await get(null, id, { media: true })).status, 404);
  assert.equal(
    (await circleStory(request(id, "?" + new URLSearchParams({ token })), id)).status,
    401,
  );
  assert.equal(Number((await sql`select count(*) as n from circle_story_views`)[0].n), 0);

  await sql`insert into account_limits(user_id,suspended_until) values (${author.id},now()+interval '1 hour')`;
  assert.equal((await get(token)).status, 404);
  assert.equal((await get(token, id, { media: true })).status, 404);
  assert.equal((await mint(author)).status, 403);
  await sql`delete from account_limits where user_id=${author.id}`;
  assert.equal((await get(token)).status, 200);

  await sql`update circle_stories set created_at=now() - interval '2 days', expires_at=now() - interval '1 second' where id=${id}`;
  assert.equal((await get(token, id, { media: true })).status, 404);
  assert.equal((await mint(author)).status, 404);
  const realNow = Date.now;
  try {
    Date.now = () => Date.parse(expiresAt) + 100;
    const expired = await get(token);
    assert.equal(expired.status, 200);
    assert.deepEqual(await expired.json(), { state: "expired" });
    assert.equal((await get(token, id, { media: true })).status, 404);
  } finally {
    Date.now = realNow;
  }
  console.log(
    "circle-story-public: owner mint, guest privacy, Range/HEAD, tampering, and expiry verified",
  );
} finally {
  await vite.close();
}
