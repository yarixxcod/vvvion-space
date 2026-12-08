// Run against a locally built Nitro server with a disposable database.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, copyFile, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";

const data = await mkdtemp(join(tmpdir(), "vv-mobile-http-"));
const port = Number(process.env.MOBILE_SMOKE_PORT || 8864);
const base = "http://127.0.0.1:" + port;
const api = base + "/api/mobile/v1";
const secret = "local-mobile-http-smoke-secret-not-for-production";
const actor = "mobile-smoke-actor", token = randomUUID();
const cookieName = "__Host-grok-auth.session_token";
let child;
try {
  const db = new PGlite(data);
  try {
    await db.exec("create table _migrations(name text primary key, applied_at timestamptz not null default now())");
    for (const name of (await readdir("migrations")).filter(path => path.endsWith(".sql")).sort()) {
      await db.transaction(async tx => {
        await tx.exec(await readFile(join("migrations", name), "utf8"));
        await tx.query("insert into _migrations(name) values ($1)", [name]);
      });
    }
    await db.query('insert into "user" (id,name,email,"emailVerified") values ($1,\'Fixture\',\'mobile@test.invalid\',true)',[actor]);
    await db.query('insert into "session" (id,"userId",token,"expiresAt","updatedAt") values (\'mobile-session\',$1,$2,now()+interval \'1 hour\',now())',[actor,token]);
    await db.query("insert into posts(id,user_id,body) values ('d9d072ed-3157-45f1-b7e8-0533ecb72353',$1,'<p>First entry</p>')",[actor]);
  } finally { await db.close(); }
  await mkdir(".output/server/_libs",{recursive:true});
  for (const name of ["pglite.data", "pglite.wasm", "initdb.wasm"])
    await copyFile(join("node_modules/@electric-sql/pglite/dist",name), join(".output/server/_libs",name));
  child = spawn(process.execPath, [".output/server/index.mjs"], {
    env: { PATH: process.env.PATH, HOME: data, DATABASE_URL:"", PGLITE_DATA_DIR:data, PORT:String(port),
      NITRO_PORT:String(port), NITRO_HOST:"127.0.0.1", BETTER_AUTH_URL:base, BETTER_AUTH_SECRET:secret,
      VITE_AUTH_ENABLED:"true",NODE_ENV:"production" }, stdio:["ignore","ignore","inherit"],
  });
  let healthy;
  for (let i=0;i<60;i++) {
    healthy = await fetch(base+"/api/health",{signal:AbortSignal.timeout(2500)}).then(r=>r.ok,()=>false);
    if (healthy || child.exitCode != null) break;
    await delay(400);
  }
  assert.ok(healthy);
  const cookie = (await serializeSignedCookie(cookieName, token, secret)).split(";")[0];
  const auth = {cookie};
  const get = (path, options={}) => fetch(api+path,{signal:AbortSignal.timeout(6500),...options});
  const config = await get("/config");
  assert.equal(config.status,200);
  const settings = await config.json();
  assert.equal(settings.api,"mobile/1");
  assert.equal(settings.tabs.length,8);
  const etag = config.headers.get("etag");
  assert.ok(etag);
  const unchanged = await get("/config",{headers:{"if-none-match":etag}});
  assert.equal(unchanged.status,304);
  assert.equal(await unchanged.text(),"");
  assert.equal((await get("/config",{method:"HEAD"})).headers.get("etag"),etag);
  const anonymous = await get("/me");
  assert.equal(anonymous.status,401);
  assert.equal((await anonymous.json()).code,"unauthorized");
  const session = await get("/me",{headers:auth});
  const account = await session.json();
  assert.equal(session.status,200,JSON.stringify(account));
  assert.equal(account.user.id,actor);
  assert.equal(session.headers.get("cache-control"),"private, no-store");
  const feed = await get("/feed?limit=1",{headers:auth}).then(r=>r.json());
  assert.equal(feed.items[0].text,"First entry");
  const postHeaders = {...auth, "x-vvvion-app":"1",origin:base,"content-type":"application/json","idempotency-key":"smoke-like-1234"};
  const like = () => get("/feed/"+feed.items[0].id+"/like",{method:"POST",headers:postHeaders,body:'{"liked":true}'});
  assert.equal((await (await like()).json()).likes,1);
  assert.equal((await (await like()).json()).likes,1);
  const models = await get("/models");
  assert.equal(models.status,200);
  assert.ok(Array.isArray((await models.json()).models));
  const snapshot = await get("/sync",{headers:auth});
  const full = await snapshot.json();
  assert.equal(snapshot.status,200,JSON.stringify(full).slice(0,200));
  assert.equal(full.reset,true);
  const later = await get("/sync?since="+encodeURIComponent(full.now),{headers:auth});
  const delta = await later.json();
  assert.equal(later.status,200,JSON.stringify(delta).slice(0,200));
  assert.equal(delta.reset,false);
  assert.equal(delta.bank,undefined);
  assert.equal(delta.feed.items.length,0);
  const legacy = await fetch(base+"/api/shop/catalog");
  assert.equal(legacy.status,200);
  assert.ok(Array.isArray((await legacy.json()).items));
  console.log("Mobile HTTP: ETag/304 + HEAD, auth, feed, persistent like idempotency, models, sync delta, existing catalog OK");
} finally {
  if (child && child.exitCode == null) {
    child.kill("SIGTERM");
    await Promise.race([new Promise(resolve=>child.once("exit",resolve)),delay(2500)]);
  }
  await rm(data,{recursive:true,force:true});
}
