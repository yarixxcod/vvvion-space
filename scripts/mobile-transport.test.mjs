import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as crypto from "node:crypto";
import * as net from "node:net";
import * as zlib from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

function fixture(path, deps) {
  const built = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", built)(name => {
    if (!(name in deps)) throw new Error("Missing test dependency: " + name);
    return deps[name];
  }, mod, mod.exports);
  return mod.exports;
}

function transport(db) {
  return fixture("src/lib/mobile/http.server.ts", {
    "./backend-host.ts": fixture("src/lib/mobile/backend-host.ts", { "node:net": net }),
    "node:crypto": crypto, "node:zlib": zlib,
    "@/lib/auth/server": {
      authConfigured: true,
      auth: { api: { getSession: async ({headers, query}) => {
        if (headers.get("authorization")) {
          assert.equal(headers.has("cookie"), false);
          if (headers.has("host")) {
            assert.equal(headers.get("host"), "vvvion.space");
            assert.equal(headers.get("x-forwarded-host"), "vvvion.space");
            assert.equal(headers.get("x-forwarded-proto"), "https");
            assert.equal(headers.has("forwarded"), false);
            assert.equal(headers.has("x-grok-identity"), false);
            assert.deepEqual(query, { disableCookieCache: true, disableRefresh: true });
          }
          return headers.get("authorization") === "Bearer good" ? { user: { id: "bearer-user" } } : null;
        }
        const cookie = headers.get("cookie");
        return cookie ? { user: { id: cookie } } : null;
      } } },
    },
    "@/lib/auth/gate-identity.server": { gateIdentityEnabled() { return false; } },
    "@/lib/social/access": { async assertActive(actor) { if (actor === "banned") throw new Error("Аккаунт заблокирован"); } },
    "@/lib/db": { async getSql() {
      return (chunks, ...params) => db.query(chunks.reduce((text,chunk,i) => text + (i ? "$"+i : "") + chunk, ""), params).then(result => result.rows);
    } },
  });
}
const url = "https://vvvion.space/api/mobile/v1/config";
test("mobile headers: public ETag/304 + HEAD and gzip, personal data never public", async () => {
  const { mobileGet } = transport();
  const first = await mobileGet(new Request(url, {headers: {"Accept-Encoding":"gzip"}}), "public", () => ({ text: "a".repeat(900) }));
  assert.match(first.headers.get("etag"), /^W\//);
  assert.match(first.headers.get("cache-control"), /^public/);
  assert.equal(first.headers.get("content-encoding"), "gzip");
  assert.equal(JSON.parse(zlib.gunzipSync(Buffer.from(await first.arrayBuffer()))).text.length, 900);
  const etag = first.headers.get("etag");
  const second = await mobileGet(new Request(url, {headers: {"If-None-Match":etag}}), "public", () => ({ text: "a".repeat(900) }));
  assert.equal(second.status, 304);
  assert.equal(await second.text(), "");
  const head = await mobileGet(new Request(url,{method:"HEAD"}), "public", () => ({ text: "a".repeat(900) }));
  assert.equal(head.headers.get("etag"), etag);
  assert.equal(await head.text(), "");
  const privateRoute = headers => mobileGet(new Request(url,{headers}), "personal", actor => ({ id:actor.id }));
  assert.equal((await privateRoute({"if-none-match":"*"})).status,401);
  assert.equal((await privateRoute({"authorization":"Bearer broken",cookie:"alice"})).status,401);
  assert.equal((await privateRoute({cookie:"banned"})).status,403);
  const verified = await privateRoute({authorization:"Bearer good",cookie:"alice"});
  assert.equal(verified.headers.get("cache-control"),"private, no-store");
  assert.match(verified.headers.get("vary"),/Cookie, Authorization, X-VVVion-App/);
  assert.deepEqual(await verified.json(),{id:"bearer-user"});
});
test("backend account reads accept only verified Bearer; legacy cookies still work", async () => {
  const { mobileGet, mobileMutationAllowed } = transport();
  const alias = "https://backend.vvvion.space/api/mobile/v1/me";
  const me = (headers, origin = alias) => mobileGet(new Request(origin, { headers }), "personal",
    actor => ({ id: actor.id }));
  assert.equal((await me({ cookie: "old-session" })).status, 401);
  assert.equal((await me({ cookie: "old-session", authorization: "Bearer broken" })).status, 401);
  const own = await me({ cookie: "other-session", authorization: "Bearer good", "x-grok-identity": "ignored" });
  assert.equal(own.status, 200);
  assert.deepEqual(await own.json(), { id: "bearer-user" });
  assert.equal((await me({ cookie: "old-session" }, url)).status, 200);
  assert.equal(mobileMutationAllowed(new Request(alias, {
    method: "POST", headers: { origin: "https://backend.vvvion.space", "x-vvvion-app": "1" },
  })), false);
  assert.equal(mobileMutationAllowed(new Request(alias, {
    method: "POST", headers: { origin: "https://vvvion.space", "x-vvvion-app": "1" },
  })), true);
});

test("mobile POST checks origin and deduplicates actor-scoped mutations in SQL", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(readFileSync("migrations/0082_mobile_transport.sql", "utf8"));
  const { mobilePost } = transport(db);
  let count = 0;
  const invoke = async (_actor, body) => ({ likes: ++count, body });
  const call = (body, cookie="alice", extra={}) => mobilePost(new Request(url,{
    method:"POST", headers:{ "Content-Type":"application/json","X-VVVion-App":"1","Origin":"https://vvvion.space", "Idempotency-Key":"mobile-123456", cookie, ...extra }, body:JSON.stringify(body),
  }),"feed:post-1:like",invoke);
  assert.equal((await call({one:1},"alice",{origin:"https://another.example"})).status,403);
  const a = await call({one:1,two:2});
  const b = await call({two:2,one:1});
  assert.equal(a.status,200);
  assert.deepEqual(await a.json(), await b.json());
  assert.equal(count,1);
  assert.equal((await call({one:2,two:1})).status,409);
  assert.equal((await call({two:2,one:1},"bob")).status,200);
  assert.equal(count,2);
});
