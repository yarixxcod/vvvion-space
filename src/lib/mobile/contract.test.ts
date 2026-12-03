import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { queryConversationPage } from "../ai/chat-reads.server.ts";
import type { Sql } from "../db.ts";
import { queryAgentMessages } from "../social/agent-messages.server.ts";
import { EMPTY_FEED_QUERY, feedSelect } from "../social/feed-query.ts";
import { MobileError, mobileGet, mobilePage, pageFrom } from "./http.ts";

const endpoint = "https://vvvion.space/api/mobile/v1";
const auth = async (request: Request) => {
  if (request.headers.get("Cookie") !== "session=alice") throw new MobileError("unauthorized");
  return { id: "alice" };
};

test("cookie auth precedes reads and conditional responses", async () => {
  const read = ({ id }: { id: string }) => ({ id, vubliBalance: 12 });
  const headers = { Cookie: "session=alice" };
  const request = new Request(endpoint + "/profile", { headers });
  const profile = await mobileGet(request, auth, read);
  assert.deepEqual(await profile.json(), { id: "alice", vubliBalance: 12 });
  assert.equal(profile.headers.get("Cache-Control"), "private, no-store");

  const catalog = await mobileGet(request, auth, read, true);
  const etag = catalog.headers.get("ETag");
  assert.ok(etag);
  assert.equal(catalog.headers.get("Cache-Control"), "private, no-cache");
  const conditional = await mobileGet(new Request(request, { headers: { ...headers, "If-None-Match": `W/${etag}` } }), auth, read, true);
  assert.equal(conditional.status, 304);
  assert.equal(await conditional.text(), "");
  const anonymous = await mobileGet(new Request(endpoint, { headers: { "If-None-Match": etag } }), auth, () => assert.fail("anonymous read"), true);
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).code, "unauthorized");
  assert.equal(anonymous.headers.get("ETag"), null);
});

test("invalid pagination, rate limits, and internal failures use stable error codes", async () => {
  for (const [query, code] of [["limit=51", "bad_limit"], ["cursor=a", "bad_cursor"]]) {
    const request = new Request(endpoint + "?" + query, { headers: { Cookie: "session=alice" } });
    const response = await mobileGet(request, auth, (_user, url) => pageFrom(url, "feed"));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, code);
  }
  const request = new Request(endpoint);
  const limited = await mobileGet(request, async () => { throw new MobileError("rate_limited"); }, () => null);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "600");
  const failed = await mobileGet(request, async () => ({ id: "alice" }), () => { throw Error("private SQL"); });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { code: "unavailable", message: "Раздел временно недоступен" });
});

test("Postgres reads keep account boundaries and paginate tied timestamps", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table "user" (id text primary key, name text, image text);
      insert into "user" values ('alice', 'Alice', null), ('bob', 'Bob', null);
    `);
    for (const name of ["0002_posts.sql", "0005_account.sql", "0071_saved_chat_pins.sql"]) {
      await db.exec(await readFile(new URL("../../../migrations/" + name, import.meta.url), "utf8"));
    }
    await db.exec(`
      alter table posts add column parent_id text, add column hidden_at timestamptz;
      create table circle_agent_messages (id text, recipient_id text, title text, body text, created_at timestamptz);
      insert into saved_chats values
        ('alice-a', 'alice', 'First', '[{"role":"assistant","model":"model-a","content":"sample"}]', now(), '2026-11-01 12:00:00.000001Z', false),
        ('alice-b', 'alice', 'Second', '[{"role":"assistant","model":"model-b","content":"SAMPLE beta"}]', now(), '2026-11-01 12:00:00.000001Z', true),
        ('bob-chat', 'bob', 'Private', '[{"role":"assistant","content":"sample"}]', now(), '2026-11-01 12:00:00.000002Z', true);
      insert into circle_agent_messages values
        ('notice-a', 'alice', 'Personal', 'Alice only', now()),
        ('notice-b', 'bob', 'Personal', 'Bob only', now()),
        ('announcement', null, 'Public', 'All users', now());
      insert into posts values
        ('hidden', 'bob', 'Hidden', now(), null, now()),
        ('reply', 'bob', 'Reply', now(), 'post-a', null),
        ('post-a', 'alice', 'Visible', now(), null, null),
        ('post-b', 'bob', 'Visible', now(), null, null);
    `);
    const sql = { query: async <T,>(query: string, values: unknown[]) => (await db.query<T>(query, values)).rows } as Sql;
    const scope = "conversations:sample";
    const first = mobilePage(await queryConversationPage(sql, "alice", { limit: 1, cursor: null }, "sample"), 1, scope, (row) => row);
    assert.deepEqual(first.items.map(({ id, model, preview, pinned }) => ({ id, model, preview, pinned })),
      [{ id: "alice-b", model: "model-b", preview: "SAMPLE beta", pinned: true }]);
    assert.ok(first.nextCursor);
    const cursorUrl = new URL(endpoint + "?cursor=" + first.nextCursor);
    assert.throws(() => pageFrom(cursorUrl, "notifications"), { code: "bad_cursor" });
    assert.deepEqual((await queryConversationPage(sql, "alice", pageFrom(cursorUrl, scope), "sample"))
      .map((row) => row.id), ["alice-a"]);
    assert.deepEqual((await queryAgentMessages(sql, "alice", 50)).map((row) => row.id), ["notice-a", "announcement"]);

    const feedQuery = feedSelect("alice", EMPTY_FEED_QUERY, { limit: 1, cursor: null });
    const feed = await sql.query<{ id: string; created_at: string }>(feedQuery.sql, feedQuery.values);
    assert.deepEqual(feed.map((row) => row.id), ["post-b", "post-a"]);
    const next = feedSelect("alice", EMPTY_FEED_QUERY, { limit: 1, cursor: { id: feed[0].id, at: feed[0].created_at } });
    assert.deepEqual((await sql.query<{ id: string }>(next.sql, next.values)).map((row) => row.id), ["post-a"]);
  } finally {
    await db.close();
  }
});
