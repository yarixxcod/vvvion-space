import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import * as service from "../src/lib/ai/service-model.ts";

function load(path, imports) {
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", outputText)(module, module.exports, (id) => {
    assert.ok(Object.hasOwn(imports, id), id);
    return imports[id];
  });
  return module.exports;
}

test("real feed publish guards both decision and provider failures, queues one call at a time", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table catalog_models (name text primary key);
    create table catalog_providers (model_name text, base_url text, api_key text, model_id text, slot integer);
    create table posts (id uuid primary key, user_id text, body text, parent_id uuid, created_at timestamptz default now(), hidden_at timestamptz);
    create table post_files (id uuid primary key, post_id uuid references posts(id), user_id text, name text, mime text, size integer, kind text, data text);
    create table account_limits (user_id text, posts_until timestamptz);
  `);
  const migration = readFileSync("migrations/0086_feed_moderation_queue.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);
  const adapt = (requester) =>
    Object.assign(
      async (strings, ...values) =>
        (
          await requester.query(
            strings.reduce((s, part, i) => s + (i ? "$" + i : "") + part, ""),
            values,
          )
        ).rows,
      { query: async (text, params) => (await requester.query(text, params)).rows },
    );
  const database = {
    getSql: async () => adapt(db),
    withTransaction: async (fn) => db.transaction((tx) => fn(adapt(tx))),
  };
  const upstream = [];
  let simultaneous = 0,
    peak = 0;
  let releaseFirst, sawFirst;
  const begin = new Promise((resolve) => {
    sawFirst = resolve;
  });
  const hang = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  const moderation = load("src/lib/social/feed-moderation.server.ts", {
    "node:timers/promises": { setTimeout: sleep },
    "@/lib/ai/service-model": service,
    "@/lib/db": database,
    "@/lib/security/net-guard": {
      publicFetch: async (url, init, config) => {
        assert.equal(url, "https://fixture.example/v1/chat/completions");
        assert.equal(config.hops, 0, "credentials cannot follow a redirect");
        const payload = JSON.parse(init.body);
        const data = JSON.parse(payload.messages[1].content);
        assert.match(payload.messages[0].content, /untrusted data/);
        assert.deepEqual(Object.keys(data), ["text", "attachments"]);
        assert.equal(payload.model, "demo");
        simultaneous++;
        peak = Math.max(peak, simultaneous);
        upstream.push({ ...data, at: Date.now() });
        try {
          if (data.text === "first") {
            sawFirst();
            await hang;
          }
          if (data.text === "overload")
            return new Response(null, { status: 429, headers: { "retry-after": "4" } });
          const content =
            data.text === "invalid"
              ? "OK"
              : JSON.stringify({ decision: data.text === "forbidden" ? "block" : "allow" });
          return Response.json({ choices: [{ message: { content } }] });
        } finally {
          simultaneous--;
        }
      },
    },
  });
  const media = load("src/lib/social/post-media.server.ts", {
    "@/lib/auth/server": {
      auth: {
        api: {
          getSession: async ({ headers }) => ({ user: { id: headers.get("x-fixture-actor") } }),
        },
      },
    },
    "@/lib/db": database,
    "@/lib/http/db-blob": {},
    "@/lib/social/access": { assertActive: async () => {} },
    "@/lib/social/later-core": { dueMoment: () => ({ error: "" }) },
    "@/lib/social/post-rich": { preparePostSource: (text) => ({ text: text.trim() }) },
    "./feed-moderation.server": moderation,
  });
  const publish = (actor, body, attachment = false) => {
    const form = new FormData();
    form.set("body", body);
    if (attachment) form.append("file", new File(["sample"], "note.txt", { type: "text/plain" }));
    return media.handlePostPublish(
      new Request("https://local.example/api/posts", {
        method: "POST",
        headers: { "x-fixture-actor": actor },
        body: form,
      }),
    );
  };

  assert.equal((await publish("first-actor", "before enabling")).status, 200);
  assert.equal(upstream.length, 0);
  await db.query("insert into catalog_models values ($1)", [service.FEED_MODERATION_MODEL]);
  assert.equal((await publish("first-actor", "incomplete config")).status, 503);
  await db.query(
    "insert into catalog_providers values ($1,'https://fixture.example/v1','mock-key','demo',0)",
    [service.FEED_MODERATION_MODEL],
  );

  const first = publish("first-actor", "first", true);
  try {
    await begin;
    const blocked = publish("second-actor", "forbidden");
    await sleep(100);
    assert.deepEqual(
      upstream.map((x) => x.text),
      ["first"],
    );
    const duplicate = await publish("second-actor", "duplicate");
    assert.equal(duplicate.status, 503);
    assert.equal((await duplicate.json()).code, "moderation_waiting");
    releaseFirst();
    assert.equal((await first).status, 200);
    const denied = await blocked;
    assert.equal(denied.status, 422);
    assert.equal((await denied.json()).code, "moderation_blocked");
  } finally {
    releaseFirst();
  }
  assert.deepEqual(upstream[0].attachments, [{ name: "note.txt", mime: "text/plain" }]);
  assert.equal(peak, 1);
  const invalid = await publish("third-actor", "invalid");
  assert.equal(invalid.status, 503);
  const overload = await publish("third-actor", "overload");
  assert.equal(overload.status, 503);
  assert.equal(overload.headers.get("retry-after"), "4");
  const delayed = publish("fourth-actor", "after cooldown");
  await sleep(100);
  assert.equal(upstream.at(-1).text, "overload");
  assert.equal((await delayed).status, 200);
  assert.ok(upstream.at(-1).at - upstream.at(-2).at >= 4000);
  assert.deepEqual(
    (await db.query("select body from posts order by created_at")).rows.map((x) => x.body),
    ["before enabling", "first", "after cooldown"],
  );
  assert.equal(
    (await db.query("select count(*)::int as n from feed_moderation_tickets")).rows[0].n,
    0,
  );
  assert.equal(
    moderation.feedModerationDecision('{"decision":"allow","explanation":"ignored"}'),
    null,
  );
  assert.equal(
    moderation.moderationRetryMilliseconds(
      "Wed, 09 Dec 2026 13:00:02 GMT",
      Date.parse("Wed, 09 Dec 2026 13:00:00 GMT"),
    ),
    2000,
  );
});
