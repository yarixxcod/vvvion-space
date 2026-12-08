import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import * as parse5 from "parse5";
import * as feedQuery from "../src/lib/social/feed-query.ts";

async function load(path, imports) {
  const { outputText } = ts.transpileModule(await readFile(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const result = {};
  new Function("require", "exports", outputText)(id => {
    if (Object.hasOwn(imports, id)) return imports[id];
    throw Error(`Fixture import missing: ${id}`);
  }, result);
  return result;
}

test("mobile feed keyset, actor-scoped mutations, durable delta and shelf/widgets shape", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table "user" (id text primary key,name text,image text);
      create table posts (id text primary key,user_id text,body text,created_at timestamptz not null default now(),parent_id text references posts on delete cascade,hidden_at timestamptz);
      create table post_likes (post_id text references posts on delete cascade,user_id text,primary key(post_id,user_id));
      create table post_files(id text primary key,post_id text references posts on delete cascade,created_at timestamptz not null default now(),name text,mime text,size int,kind text);
      create table account_limits(user_id text primary key, posts_until timestamptz);
      create table shelf_books(id text primary key,owner_id text,title text,author text,language text default '',format text,cover text,file_name text default '',
        words int default 0,chapters int default 0,added_at timestamptz not null default now());
      create table shelf_progress(book_id text,user_id text,chapter int,ratio double precision,primary key(book_id,user_id));
      create table weather_cities(user_id text,city text,added_at timestamptz default now());
      insert into "user" values ('alice','Alice','/api/avatar/alice?v=123456'),('bob','Bob',null);
    `);
    await db.exec(await readFile("migrations/0083_mobile_feed_changes.sql", "utf8"));
    const asSql = (executor) => {
      const sql = (parts, ...params) => sql.query(parts.reduce((q, part, index) => q + (index ? "$" + index : "") + part, ""), params);
      sql.query = async (q, params = []) => (await executor.query(q, params)).rows;
      return sql;
    };
    const dbImports = { getSql: async () => asSql(db), withTransaction: fn => db.transaction(tx => fn(asSql(tx))) };
    const dummyWrapper = () => ({ middleware() { return this; }, validator() { return this; }, handler(fn) { return fn; } });
    const postRich = { preparePostSource: raw => ({ text: raw.trim() }) };
    const dependencies = {
      "@tanstack/react-start": { createServerFn: dummyWrapper },
      "@/lib/auth/middleware": {},
      "@/lib/db": dbImports,
      "@/lib/social/achievements": { grantAchievement() {} },
      "@/lib/social/access": { assertActive: async () => ({}), loadAccess: async () => ({ role: "member" }) },
      "@/lib/social/post-rich": postRich,
    };
    const feed = await load("src/lib/social/feed.ts", { ...dependencies, "./feed-query": feedQuery });
    const shelf = await load("src/lib/books/shelf.ts", dependencies);
    const widgets = await load("src/lib/social/widgets.server.ts", {
      "@/lib/db": dbImports, "@/lib/pay/topup.server": { readWalletBalance: async user => user === "alice" ? 9 : 47 },
    });
    const api = await load("src/lib/mobile/community.server.ts", {
      "@/lib/db": dbImports, "@/lib/social/feed": feed, "@/lib/social/post-rich": postRich,
      "@/lib/books/shelf": shelf, "@/lib/social/widgets.server": widgets, parse5,
      "@/lib/mobile/http.server": { mobileError(status, message) { throw Object.assign(Error(message), { status }); } },
    });
    const ids = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333", "44444444-4444-4444-4444-444444444444"];
    const [older, newer, hidden, book] = ids;
    // Both dates round to the same millisecond in JSON. The cursor must use
    // raw DB microseconds; encoding the public date would skip the older row.
    await db.query("insert into posts(id,user_id,body,created_at) values ($1,'alice','<p>First &amp; other</p>', '2026-01-01 01:00:00.331189+00'),($2,'alice','Second','2026-01-01 01:00:00.331221+00')", [older, newer]);
    await db.query("insert into posts(id,user_id,body,hidden_at) values($1,'alice','private',now())", [hidden]);
    await db.query("insert into post_files(id,post_id,name,mime,size,kind) values ($1,$2,'test.png','image/png',42,'image')", [book, newer]);
    const first = await api.readMobileFeed("alice", { limit: 1 });
    assert.equal(first.items[0].id, newer);
    assert.deepEqual(first.items[0].author, { id: "alice", name: "Alice", avatar: "/api/avatar/alice?v=123456" });
    assert.deepEqual(first.items[0].media[0], { url: `/api/post-file/${book}`, w: null, h: null, type: "image", name: "test.png", mime: "image/png", size: 42 });
    const next = await api.readMobileFeed("alice", { limit: 1, cursor: first.nextCursor });
    assert.equal(next.items[0].id, older);
    assert.equal(next.items[0].text, "First & other");
    assert.equal(next.nextCursor, null);
    await assert.rejects(api.readMobileFeed("alice", { cursor: "junk___bad" }), { status: 400 });
    const initial = await api.readMobileFeedDelta("alice", null);
    assert.equal(initial.reset, true);
    assert.equal(initial.items.length, 2);
    assert.equal(initial.deleted.length, 0);
    assert.deepEqual(await api.writeMobileLike("alice", newer, { liked: true }), { ok: true, likes: 1, liked: true });
    assert.deepEqual(await api.writeMobileLike("alice", newer, { liked: true }), { ok: true, likes: 1, liked: true });
    assert.equal((await api.writeMobileComment("bob", newer, { text: "Comment" })).comments, 1);
    assert.equal((await api.readMobileFeed("bob", { limit: 1 })).items[0].liked, false);
    await assert.rejects(api.writeMobileLike("alice", hidden, {}), { status: 404 });
    await assert.rejects(api.writeMobileComment("alice", hidden, { text: "Not visible" }), { status: 404 });
    await db.query("delete from posts where id = $1 or id = $2", [older, hidden]);
    await new Promise(resolve => setTimeout(resolve, 2));
    const delta = await api.readMobileFeedDelta("alice", initial.until);
    assert.equal(delta.reset, false);
    assert.deepEqual(delta.deleted, [older]);
    assert.deepEqual(delta.items.map(row => row.id), [newer]);
    assert.equal(delta.items[0].comments, 1);
    assert.equal(delta.items[0].likes, 1);

    const png = "data:image/png;base64,iVBORw0KGgo=";
    await db.query("insert into shelf_books(id,owner_id,title,author,format,cover) values($1,'alice','Title','Author','epub',$2)", [book,png]);
    await db.query("insert into shelf_progress values ($1,'alice',4,0.5)", [book]);
    const mine = await api.readMobileBooks("alice");
    assert.deepEqual(mine.shelf[0].progress, { chapter: 4, ratio: 0.5 });
    assert.match(mine.shelf[0].cover, /cover$/);
    assert.deepEqual((await api.readMobileBooks("bob")).shelf[0].progress, { chapter: 0, ratio: 0 });
    assert.equal((await api.readMobileBookCover(book)).mime, "image/png");
    await db.exec("insert into weather_cities(user_id,city) values('alice','Almaty'),('bob','Brest')");
    const myWidgets = await api.readMobileWidgets("alice");
    assert.equal(myWidgets.widgets[0].value, 9);
    assert.deepEqual(myWidgets.widgets[1].value, { city: "Almaty" });
    assert.equal(myWidgets.widgets.length, 2);
    assert.equal((await api.readMobileWidgets("bob")).widgets[1].title, "Brest");
  } finally { await db.close(); }
});
