import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import * as feedQuery from "../src/lib/social/feed-query.ts";
import * as mark from "../src/lib/screen/mark.ts";
import * as postTree from "../src/lib/social/post-tree.ts";

async function load(path, imports) {
  const { outputText } = ts.transpileModule(await readFile(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const result = {};
  new Function("require", "exports", outputText)((id) => { if (Object.hasOwn(imports, id)) return imports[id]; throw Error(`Fixture import missing: ${id}`); }, result);
  return result;
}

test("the feed of the app: pages, threads, likes on replies, deletion by the author only", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table "user" (id text primary key,name text,image text);
      create table members(user_id text,role text); create table premium_grants(user_id text,until_at timestamptz);
      create table posts (id text primary key,user_id text,body text,created_at timestamptz not null default now(),parent_id text references posts on delete cascade,hidden_at timestamptz);
      create table post_likes (post_id text references posts on delete cascade,user_id text,primary key(post_id,user_id));
      create table post_files(id text primary key,post_id text references posts on delete cascade,created_at timestamptz not null default now(),name text,mime text,size int,kind text);
      create table post_shares(post_id text primary key,token text);
      create table screen_videos(id text primary key,title text,thumb text,embed_url text,provider text,created_at timestamptz default now());
      insert into "user" values ('alice','Alice',null),('bob','Bob',null);
      insert into members values ('alice','admin');`);
    const sql = (parts, ...params) => sql.query(parts.reduce((q, part, index) => q + (index ? "$" + index : "") + part, ""), params);
    sql.query = async (q, params = []) => (await db.query(q, params)).rows;
    const wrapper = () => ({ middleware() { return this; }, validator() { return this; }, handler(fn) { return fn; } });
    const active = { assertActive: async () => ({}) };
    const feed = await load("src/lib/social/feed.ts", {
      "@tanstack/react-start": { createServerFn: wrapper }, "@/lib/auth/middleware": {}, "@/lib/db": { getSql: async () => sql },
      "@/lib/social/achievements": {}, "@/lib/social/access": active, "@/lib/social/post-rich": {}, "./feed-query": feedQuery,
    });
    const mobileError = (status, message) => { throw Object.assign(Error(message), { status }); };
    const wall = await load("src/lib/mobile/wall.server.ts", {
      "@/lib/db": { getSql: async () => sql }, "@/lib/screen/mark": mark, "@/lib/social/feed": feed, "@/lib/social/feed-query": feedQuery, "@/lib/social/post-tree": postTree,
      "@/lib/social/circle-desk": { deskId: (id) => id }, "@/lib/social/support-core": {}, "./http.server": { mobileError },
      "./circle.server": { cardsFor: async (_sql, ids) => new Map(ids.screen.map((id) => [id, { kind: "video", id, title: "Clip", note: "", path: "" }])), spoken: (work) => work(), reader: async () => "alice" },
    });
    const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    await db.query("insert into screen_videos(id,title,thumb,embed_url,provider) values($1,'Clip','https://i.example/t.jpg','https://www.youtube.com/embed/x','youtube')", [id(99)]);
    for (let n = 1; n <= 17; n++) await db.query("insert into posts(id,user_id,body,created_at) values($1,'alice',$2,now() - ($3 || ' minutes')::interval)", [id(n), n === 1 ? `## Hello\n\n**bold** ⟦screen:${id(99)}⟧` : `plain ${n}`, String(n)]);
    await db.query("insert into posts(id,user_id,body,parent_id) values($1,'bob','reply',$2)", [id(50), id(1)]);

    const first = await wall.wallRead("bob", new URLSearchParams());
    assert.equal(first.posts.length, 15);
    assert.equal(first.hasMore, true);
    const [top] = first.posts;
    assert.deepEqual([top.author.admin, top.author.premium, top.mine, top.replies], [true, false, false, 1]);
    assert.match(JSON.stringify(top.nodes), /"t":"h2".*"t":"b"/);
    assert.equal(top.text, undefined);
    assert.equal(first.posts[1].text, "plain 2");
    assert.equal(top.cards[0].thumb, "https://i.example/t.jpg");
    const rest = await wall.wallRead("bob", new URLSearchParams({ offset: String(first.nextOffset) }));
    assert.deepEqual([rest.posts.length, rest.hasMore], [2, false]);

    const thread = await wall.wallRead("alice", new URLSearchParams({ id: id(1) }));
    assert.deepEqual(thread.posts.map((post) => post.parentId), [null, id(1)]);
    assert.deepEqual(await wall.wallAct("alice", { action: "post-like", postId: id(50), on: true }), { liked: true, likes: 1 });
    assert.deepEqual(await wall.wallAct("alice", { action: "post-like", postId: id(50), on: true }), { liked: true, likes: 1 });
    assert.deepEqual(await wall.wallAct("alice", { action: "post-like", postId: id(50), on: false }), { liked: false, likes: 0 });
    await assert.rejects(wall.wallAct("alice", { action: "post-like", postId: id(77), on: true }), { status: 404 });

    await wall.wallAct("bob", { action: "post-delete", postId: id(2) });
    assert.equal((await db.query("select 1 from posts where id=$1", [id(2)])).rows.length, 1);
    await wall.wallAct("alice", { action: "post-delete", postId: id(2) });
    assert.equal((await db.query("select 1 from posts where id=$1", [id(2)])).rows.length, 0);
    const link = await wall.wallAct("bob", { action: "post-share", postId: id(1) });
    assert.match(link.path, /^\/p\/[\w-]{16,}$/);
  } finally { await db.close(); }
});
