import assert from "node:assert/strict";
import { createServer } from "vite";
import { createServer as createHttpServer } from "node:http";
import { once } from "node:events";

delete process.env.DATABASE_URL;
for (const key of Object.keys(process.env))
  if (key.startsWith("VVVION_S3_")) delete process.env[key];
process.env.PGLITE_DATA_DIR = "memory";
process.env.VITE_AUTH_ENABLED = "true";
process.env.BETTER_AUTH_URL = "http://localhost:8080";

const origin = "http://localhost:8080";
const base = origin + "/api/circle/stories";
const limit = 50 * 1024 * 1024;
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2UAAAAASUVORK5CYII=",
  "base64",
);
const bytes = (name, ...chunks) => {
  const data = Buffer.concat(chunks);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length + 8);
  head.write(name, 4);
  return Buffer.concat([head, data]);
};
// Structural fixture checks the parser and 120-second boundary, not codec decoding.
function mp4(milliseconds) {
  const timing = Buffer.alloc(20);
  timing.writeUInt32BE(1000, 12);
  timing.writeUInt32BE(milliseconds, 16);
  const handler = Buffer.concat([Buffer.alloc(8), Buffer.from("vide")]);
  return Buffer.concat([
    bytes("ftyp", Buffer.from("isom"), Buffer.alloc(4)),
    bytes("moov", bytes("mvhd", timing), bytes("trak", bytes("mdia", bytes("hdlr", handler)))),
    bytes("mdat", Buffer.from([3, 8, 4, 2])),
  ]);
}
const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { mirrorContext } = await vite.ssrLoadModule("/src/lib/mirror-identity.server.ts");
  const {
    circleStories,
    circleStory,
    circleStoryViews,
    circleStoryRequestOriginOk,
    purgeExpiredCircleStories,
  } = await vite.ssrLoadModule("/src/lib/social/circle-stories.server.ts");
  const { validStoryMedia } = await vite.ssrLoadModule(
    "/src/lib/social/circle-story-media.server.ts",
  );
  assert.equal(validStoryMedia("video/mp4", mp4(120_000)), true);
  assert.equal(validStoryMedia("video/mp4", mp4(121_000)), false);
  assert.equal(validStoryMedia("image/png", png), true);
  assert.equal(validStoryMedia("image/png", Buffer.from("<svg/>")), false);
  const large = Buffer.from(png);
  large.writeUInt32BE(9000, 16);
  assert.equal(validStoryMedia("image/png", large), false);

  const ctx = await auth.$context;
  async function member(name) {
    const { id } = await ctx.internalAdapter.createUser({
      name,
      email: `${name.toLowerCase()}@stories.example.test`,
      emailVerified: true,
    });
    const { token } = await ctx.internalAdapter.createSession(id);
    return { id, token };
  }
  const author = await member("Author");
  const reader = await member("Reader");
  const other = await member("Other");

  function req(person, method = "GET", path = "", body, extra = {}) {
    const headers = new Headers(person ? { authorization: "Bearer " + person.token } : {});
    if (method !== "GET" && method !== "HEAD") headers.set("origin", origin);
    if (body) headers.set("content-type", "image/png");
    for (const [k, v] of Object.entries(extra)) headers.set(k, v);
    return new Request(base + path, {
      method,
      headers,
      body,
      ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
    });
  }
  const upload = (person, data = png, extra) => circleStories(req(person, "POST", "", data, extra));
  const item = (person, id, method = "GET", extra) =>
    circleStory(req(person, method, "/" + id, undefined, extra), id);
  const mark = (person, id) => circleStoryViews(req(person, "POST", "/" + id + "/view"), id);
  const stats = (person, id) => circleStoryViews(req(person, "GET", "/" + id + "/views"), id);

  assert.equal((await circleStories(req(null))).status, 401);
  assert.equal((await upload(null)).status, 401);
  assert.equal((await upload(author, png, { origin: "https://unrelated.example" })).status, 403);
  assert.equal((await upload(author, png, { "sec-fetch-site": "same-site" })).status, 403);
  assert.equal(
    (
      await circleStories(
        new Request(base, {
          method: "POST",
          headers: { authorization: "Bearer " + author.token, "content-type": "image/png" },
          body: png,
        }),
      )
    ).status,
    403,
  );
  assert.equal((await upload(author, png, { "content-type": "image/svg+xml" })).status, 415);
  assert.equal((await upload(author, Buffer.from("<svg/>"))).status, 422);
  assert.equal((await upload(author, mp4(121_000), { "content-type": "video/mp4" })).status, 422);
  assert.equal((await upload(author, png, { "content-length": String(limit + 1) })).status, 413);
  const huge = new ReadableStream({
    start(c) {
      const part = new Uint8Array(1024 * 1024);
      for (let i = 0; i < 50; i++) c.enqueue(part);
      c.enqueue(new Uint8Array(1));
      c.close();
    },
  });
  assert.equal((await upload(author, huge)).status, 413);

  assert.equal(
    circleStoryRequestOriginOk(
      new Request("http://vvvion.space/api/circle/stories", {
        method: "POST",
        headers: {
          host: "vvvion.space",
          origin: "https://vvvion.space",
          "sec-fetch-site": "same-origin",
        },
      }),
    ),
    true,
  );
  assert.equal(
    circleStoryRequestOriginOk(
      new Request("http://vvvion.space/api/circle/stories", {
        method: "POST",
        headers: {
          host: "vvvion.space",
          origin: "http://vvvion.space",
          "sec-fetch-site": "same-origin",
        },
      }),
    ),
    false,
  );
  assert.equal(
    circleStoryRequestOriginOk(
      new Request("https://unrelated.example/api/circle/stories", {
        method: "POST",
        headers: { host: "vvvion.space", origin: "https://unrelated.example" },
      }),
    ),
    false,
  );
  assert.equal(
    circleStoryRequestOriginOk(
      new Request("https://rus.vvvion.space/api/circle/stories", {
        method: "POST",
        headers: { host: "rus.vvvion.space", origin: "https://rus.vvvion.space" },
      }),
    ),
    false,
  );

  const published = await upload(author);
  assert.equal(published.status, 201, await published.clone().text());
  const { id } = await published.json();
  const sql = await getSql();

  const feed = async (person) => (await circleStories(req(person))).json();
  const seen0 = await feed(reader);
  assert.equal(seen0.viewerId, reader.id);
  assert.equal(seen0.stories[0].author.id, author.id);
  assert.equal(seen0.stories[0].seen, false);
  assert.equal(seen0.stories[0].kind, "photo");
  assert.equal(seen0.stories[0].id, id);
  assert.equal(
    Date.parse(seen0.stories[0].expiresAt) - Date.parse(seen0.stories[0].createdAt),
    86_400_000,
  );
  assert.equal("recent" in seen0.stories[0], false);
  assert.equal((await item(null, id)).status, 401);
  const ranged = await item(reader, id, "GET", { range: "bytes=1-5" });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get("cache-control"), "private, no-store, no-transform");
  assert.equal(ranged.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.equal(ranged.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await ranged.arrayBuffer()), png.subarray(1, 6));
  assert.equal((await item(reader, id, "GET", { range: "bytes=9999-" })).status, 416);
  const head = await item(reader, id, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), String(png.length));
  assert.equal(await head.text(), "");
  assert.equal((await stats(reader, id)).status, 404);
  assert.equal((await item(reader, id, "DELETE")).status, 404);

  await Promise.all([mark(reader, id), mark(reader, id), mark(author, id), mark(other, id)]).then(
    (rr) =>
      assert.deepEqual(
        rr.map((r) => r.status),
        [204, 204, 204, 204],
      ),
  );
  assert.equal((await feed(reader)).stories[0].seen, true);
  const counts = await (await stats(author, id)).json();
  assert.equal(counts.count, 2);
  assert.deepEqual(new Set(counts.recent.map((r) => r.id)), new Set([reader.id, other.id]));
  assert.ok(counts.recent.every((r) => Number.isFinite(Date.parse(r.viewedAt))));

  for (const [blocker, blocked] of [
    [author, reader],
    [reader, author],
  ]) {
    await sql`insert into circle_blocks(blocker_id,blocked_id) values (${blocker.id},${blocked.id})`;
    assert.equal((await feed(reader)).stories.length, 0);
    assert.equal((await item(reader, id)).status, 404);
    assert.equal((await mark(reader, id)).status, 404);
    assert.equal((await (await stats(author, id)).json()).count, 1);
    await sql`delete from circle_blocks where blocker_id=${blocker.id} and blocked_id=${blocked.id}`;
  }
  await sql`update members set banned_at=now() where user_id=${author.id}`;
  assert.equal((await item(author, id)).status, 403);
  assert.equal((await item(reader, id)).status, 404);
  await sql`update members set banned_at=null where user_id=${author.id}`;
  await sql`insert into account_limits(user_id,posts_until) values (${author.id},now()+interval '1 hour')`;
  assert.equal((await upload(author)).status, 403);
  await sql`delete from account_limits where user_id=${author.id}`;

  // A forwarded host/Origin alone is rejected; the signed ingress request context
  // is the only authorization to use the mirror's origin on the canonical process.
  const mirror = {
    origin: "https://rus.vvvion.space",
    "x-forwarded-host": "rus.vvvion.space",
    "sec-fetch-site": "same-origin",
  };
  assert.equal((await upload(author, png, mirror)).status, 403);
  const mirrorPublished = await mirrorContext.run(
    { host: "rus.vvvion.space", ip: "192.0.2.2", country: "RU" },
    () => upload(author, png, mirror),
  );
  assert.equal(mirrorPublished.status, 201);
  const mirrorId = (await mirrorPublished.json()).id;
  assert.equal((await item(author, mirrorId, "DELETE")).status, 204);
  assert.equal((await sql`select 1 from circle_story_media where story_id=${mirrorId}`).length, 0);

  // Force an expiry without waiting 24h; expire access before physical cleanup.
  await sql`update circle_stories set created_at=now()-interval '25 hours',expires_at=now()-interval '1 hour' where id=${id}`;
  assert.equal((await feed(reader)).stories.length, 0);
  assert.equal((await mark(reader, id)).status, 404);
  assert.equal((await item(reader, id)).status, 404);
  assert.equal((await stats(author, id)).status, 404);
  await purgeExpiredCircleStories();
  assert.equal((await sql`select 1 from circle_story_media where story_id=${id}`).length, 0);
  assert.equal((await sql`select 1 from circle_story_views where story_id=${id}`).length, 0);

  const allowed = await upload(author, mp4(8_000), { "content-type": "video/mp4" });
  assert.equal(allowed.status, 201);
  const videoId = (await allowed.json()).id;
  assert.equal((await item(reader, videoId)).headers.get("content-type"), "video/mp4");
  const largeMedia = Buffer.alloc(1_400_000, 32);
  await sql`update circle_stories set byte_size=${largeMedia.length} where id=${videoId}`;
  await sql`update circle_story_media set data=${largeMedia} where story_id=${videoId}`;
  assert.deepEqual(Buffer.from(await (await item(reader, videoId)).arrayBuffer()), largeMedia);

  const ordered = [videoId];
  for (let i = 0; i < 4; i++) {
    // Give fixture timestamps distinct database clock ticks.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const result = await upload(author);
    assert.equal(result.status, 201);
    ordered.unshift((await result.json()).id);
  }
  assert.deepEqual(
    (await feed(reader)).stories.map((story) => story.id),
    ordered,
  );
  assert.equal((await upload(author)).status, 429);
  await sql`update circle_story_quota set publications=12 where user_id=${reader.id}`;
  await sql`insert into circle_story_quota(user_id,reset_at,publications) values (${reader.id},now()+interval '1 hour',12) on conflict do nothing`;
  assert.equal((await upload(reader)).status, 429);
  // Private local S3-compatible fixture receives real SDK requests and checks
  // signed headers/ranges; it never connects to a cloud bucket.
  const objects = new Map();
  let readCalls = 0;
  let failedPut = false;
  let failedDelete = false;
  let failedList = false;
  let holdGet;
  let observedGet;
  const oldVersions = new Set();
  let holdPut;
  let observedPut;
  const stub = createHttpServer(async (request, response) => {
    assert.match(request.headers.authorization ?? "", /^AWS4-HMAC-SHA256 /);
    const url = new URL(request.url, "http://fixture.test");
    const objectPath = url.pathname;
    if (request.method === "GET" && url.searchParams.has("versions")) {
      assert.match(objectPath, /^\/test-bucket\/?$/);
      const key = url.searchParams.get("prefix");
      assert.match(key, /^vvvion-circle-stories\/[a-f0-9-]+$/);
      if (failedList) {
        response
          .writeHead(403, { "content-type": "application/xml" })
          .end("<Error><Code>AccessDenied</Code></Error>");
        return;
      }
      response
        .writeHead(200, { "content-type": "application/xml" })
        .end(
          "<ListVersionsResult><IsTruncated>false</IsTruncated>" +
            (oldVersions.has(key)
              ? `<Version><Key>${key}</Key><VersionId>old</VersionId></Version>`
              : "") +
            "</ListVersionsResult>",
        );
      return;
    }
    assert.match(objectPath, /^\/test-bucket\/vvvion-circle-stories\/[a-f0-9-]+$/);
    if (request.method === "PUT") {
      assert.equal(request.headers["x-amz-acl"], undefined);
      assert.equal(request.headers["cache-control"], "private, no-store");
      const parts = [];
      for await (const chunk of request) parts.push(chunk);
      objects.set(objectPath, Buffer.concat(parts));
      if (observedPut) observedPut(objectPath);
      if (holdPut) await holdPut;
      if (failedPut) {
        response.writeHead(503).end();
        return;
      }
      response.writeHead(200).end();
      return;
    }
    if (request.method === "DELETE") {
      if (failedDelete) {
        response.writeHead(503).end();
        return;
      }
      if (url.searchParams.has("versionId")) {
        assert.equal(url.searchParams.get("versionId"), "old");
        oldVersions.delete(objectPath.replace("/test-bucket/", ""));
      } else {
        objects.delete(objectPath);
      }
      response.writeHead(204).end();
      return;
    }
    if (request.method !== "GET") {
      response.writeHead(405).end();
      return;
    }
    readCalls++;
    const object = objects.get(objectPath);
    if (!object) {
      response.writeHead(404).end();
      return;
    }
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range);
    const slice = object.subarray(Number(first), Number(last) + 1);
    if (observedGet) observedGet();
    if (holdGet) await holdGet;
    response
      .writeHead(206, {
        "content-range": `bytes ${first}-${last}/${object.length}`,
        "content-length": slice.length,
      })
      .end(slice);
  });
  stub.listen(0, "127.0.0.1");
  await once(stub, "listening");
  try {
    Object.assign(process.env, {
      VVVION_S3_BUCKET: "test-bucket",
      VVVION_S3_ACCESS_KEY_ID: "test-only-key",
      VVVION_S3_SECRET_ACCESS_KEY: "test-only-secret",
      VVVION_S3_ENDPOINT: `http://127.0.0.1:${stub.address().port}`,
      VVVION_S3_REGION: "us-east-1",
    });
    const publisher = await member("Private");
    let allowPut;
    holdPut = new Promise((resolve) => {
      allowPut = resolve;
    });
    const started = new Promise((resolve) => {
      observedPut = resolve;
    });
    const uploadRequest = upload(publisher);
    const pendingKey = await started;
    const pendingId = pendingKey.split("/").pop();
    assert.equal((await item(publisher, pendingId)).status, 404);
    assert.ok(!(await feed(publisher)).stories.some((s) => s.id === pendingId));
    await sql`update circle_stories set created_at=now()-interval '1 minute' where id=${pendingId}`;
    allowPut();
    holdPut = undefined;
    observedPut = undefined;

    const ready = await uploadRequest;
    assert.equal(ready.status, 201, await ready.clone().text());
    assert.equal((await ready.json()).id, pendingId);
    const justPublished = (await feed(publisher)).stories.find((s) => s.id === pendingId);
    assert.ok(Date.now() - Date.parse(justPublished.createdAt) < 60_000);
    assert.equal(
      Date.parse(justPublished.expiresAt) - Date.parse(justPublished.createdAt),
      86_400_000,
    );
    assert.equal(
      (await sql`select storage from circle_stories where id=${pendingId}`)[0].storage,
      "s3",
    );
    assert.equal(
      (await sql`select 1 from circle_story_media where story_id=${pendingId}`).length,
      0,
    );
    assert.equal((await item(null, pendingId)).status, 401);
    assert.equal((await item(publisher, pendingId, "HEAD")).status, 200);
    assert.equal(readCalls, 0);
    const s3Range = await item(other, pendingId, "GET", { range: "bytes=3-11" });
    assert.equal(s3Range.status, 206);
    assert.equal(s3Range.headers.get("content-type"), "image/png");
    assert.equal(s3Range.headers.get("location"), null);
    assert.deepEqual(Buffer.from(await s3Range.arrayBuffer()), png.subarray(3, 12));
    await sql`insert into circle_blocks(blocker_id,blocked_id) values (${publisher.id},${other.id})`;
    assert.equal((await item(other, pendingId)).status, 404);
    assert.equal(readCalls, 1);
    let releaseGet;
    holdGet = new Promise((resolve) => {
      releaseGet = resolve;
    });
    const getStarted = new Promise((resolve) => {
      observedGet = resolve;
    });
    const inFlight = item(publisher, pendingId);
    await getStarted;
    await sql`update circle_stories set created_at=now()-interval '25 hours',expires_at=now()-interval '1 hour' where id=${pendingId}`;
    releaseGet();
    assert.equal((await inFlight).status, 404);
    holdGet = undefined;
    observedGet = undefined;
    oldVersions.add(pendingKey.replace("/test-bucket/", ""));

    // An upload can reach the bucket but time out/fail before success; retain
    // its independently committed registry row for deterministic retry.
    failedPut = true;
    const unavailable = await upload(publisher);
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).code, "storage_unavailable");
    failedPut = false;
    assert.equal(objects.size, 2);
    const due = await sql`select story_id from circle_story_objects`;
    assert.equal(due.length, 2);
    await sql`update circle_story_objects set retry_at=now()`;
    failedDelete = true;
    await purgeExpiredCircleStories();
    assert.equal(objects.size, 2);
    assert.equal(
      (await sql`select 1 from circle_story_objects where attempts=1 and retry_at > now()`).length,
      2,
    );
    failedDelete = false;
    failedList = true;
    await sql`update circle_story_objects set retry_at=now()`;
    await purgeExpiredCircleStories();
    assert.equal(objects.size, 0, "current objects are removed even without version listing");
    assert.equal(oldVersions.size, 1);
    assert.equal(
      (await sql`select 1 from circle_story_objects`).length,
      2,
      "verification failure retains retry",
    );
    failedList = false;
    await sql`update circle_story_objects set retry_at=now()`;
    await purgeExpiredCircleStories();
    assert.equal(objects.size, 0);
    assert.equal(oldVersions.size, 0);
    assert.equal((await sql`select 1 from circle_story_objects`).length, 0);

    const boundaryUser = await member("Boundary");
    const video = mp4(12_000);
    const maxFile = Buffer.alloc(limit);
    video.copy(maxFile);
    maxFile.writeUInt32BE(limit - video.length, video.length);
    maxFile.write("free", video.length + 4);
    assert.equal(validStoryMedia("video/mp4", maxFile), true);
    const photoSize = Buffer.alloc(limit);
    png.copy(photoSize, 0, 0, png.length - 12);
    png.copy(photoSize, limit - 12, png.length - 12);
    // Synthetic boundary fixture, not a decoder test.
    assert.equal(validStoryMedia("image/png", photoSize), true);
    for (const [media, mime] of [
      [maxFile, "video/mp4"],
      [photoSize, "image/png"],
    ]) {
      const result = await upload(boundaryUser, media, {
        "content-type": mime,
        "content-length": String(limit),
      });
      assert.equal(result.status, 201, await result.clone().text());
      const { id } = await result.json();
      assert.equal(objects.get(`/test-bucket/vvvion-circle-stories/${id}`).length, limit);
      assert.deepEqual(
        (await sql`select byte_size,storage from circle_stories where id=${id}`)[0],
        { byte_size: limit, storage: "s3" },
      );
    }
  } finally {
    stub.closeAllConnections();
    await new Promise((resolve) => stub.close(resolve));
  }

  console.log(
    "Stories: authenticated media and mirrors, upload bounds and duration, blocks and bans, owner views, dedup, Range/HEAD, private S3 publication and retries, streaming, quotas, expiry and cascade cleanup.",
  );
} finally {
  await vite.close();
}
