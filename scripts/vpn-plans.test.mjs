import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import * as crypto from "node:crypto";
import * as net from "node:net";
function load(path, deps = {}) {
  const js = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("require", "exports", js)((id) => {
    if (id in deps) return deps[id];
    throw new Error(`Missing ${id}`);
  }, exports);
  return exports;
}
const core = load("src/lib/social/vpn-core.ts");
const builder = () => ({
  middleware() {
    return this;
  },
  validator(fn) {
    this.validate = fn;
    return this;
  },
  handler(fn) {
    const validate = this.validate || ((x) => x);
    return ({ data, userId = "alice" } = {}) => fn({ data: validate(data), context: { userId } });
  },
});
export async function vpnFixture() {
  const db = new PGlite();
  await db.exec(
    `create table "user"(id text primary key,name text,email text,"emailVerified" boolean);create table wallets(user_id text primary key,balance int,last_grant_at timestamptz);create table wallet_transfers(id text primary key,from_id text,to_id text,amount int,note text,created_at timestamptz default now());create table shop_prices(sku text primary key,price int,enabled boolean);insert into "user" values('alice','Alice','a@test',true),('bob','Bob','b@test',true),('unverified','U','u@test',false);insert into wallets values('alice',20000,now()),('bob',10,now());`,
  );
  for (const name of [
    "0030_vpn.sql",
    "0052_vpn_plane.sql",
    "0053_vpn_usage.sql",
    "0058_vpn_subscription_pull.sql",
    "0059_vpn_trials_status.sql",
    "0065_vpn_route.sql",
  ]) {
    await db.exec(readFileSync(`migrations/${name}`, "utf8"));
  }
  await db.exec(readFileSync("migrations/0125_connect_studio_voice.sql", "utf8").split("-- Video Studio")[0]);
  let queries = 0;
  const makeSql = (session) => {
    const sql = async (strings, ...values) => {
      queries++;
      return (
        await session.query(
          strings.reduce((s, p, i) => s + p + (i < values.length ? `$${i + 1}` : ""), ""),
          values,
        )
      ).rows;
    };
    sql.query = async (q, args) => {
      queries++;
      if (q.includes("pg_advisory_xact_lock")) return [];
      return (await session.query(q, args)).rows;
    };
    return sql;
  };
  const sql = makeSql(db);
  const deps = {
    "@tanstack/react-start": { createServerFn: builder,createServerOnlyFn:(fn)=>fn },
    "@/lib/auth/middleware": { authMiddleware: {} },
    "@/lib/db": {
      getSql: async () => sql,
      withTransaction: (fn) => db.transaction((tx) => fn(makeSql(tx))),
    },
    "@/lib/social/access": { assertActive: async () => {}, assertAdmin: async () => {} },
    "@/lib/social/sql-error": { isUniqueViolation: (e) => e.code === "23505" },
    "@/lib/social/prices": {
      priceOf: async (sku, fallback) =>
        Number(
          (await sql`select price from shop_prices where sku=${sku} and enabled=true`)[0]?.price ??
            fallback,
        ),
    },
    "@/lib/social/vpn-core": core,
    "@/lib/social/connect-route": load("src/lib/social/connect-route.ts"),
    "@/lib/social/push.server": {
      pushNotice: async () => {},
      pushVpnRenewal: async () => {},
      pushVpnNodeDown: async () => {},
    },
    "./connect-token.server":load("src/lib/social/connect-token.server.ts",{"node:crypto":crypto}),
    "node:crypto": crypto,
    "../mirror-identity.server": { clientAddress: (request, fallback) => request.headers.get("x-forwarded-for") || fallback },
  };
  const vpn = load("src/lib/social/vpn.ts", deps);
  await sql`update vpn_plans set enabled=true where id in ('plus','family')`;
  return {
    db,
    sql,
    vpn,
    deps,
    queries: () => queries,
    resetQueries: () => {
      queries = 0;
    },
  };
}
test("VPN plan purchase is atomic, idempotent, scoped and enforces the switch window", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    const initial = await vpn.purchaseVpn("alice", "purchase-first", "plus");
    assert.equal(initial.plan, "plus");
    assert.equal(initial.trafficBytes, 300 * 1024 ** 3);
    assert.equal(initial.deviceCap, 5);
    const before = (await sql`select balance from wallets where user_id='alice'`)[0].balance;
    await vpn.purchaseVpn("alice", "purchase-first", "plus");
    assert.equal((await sql`select balance from wallets where user_id='alice'`)[0].balance, before);
    assert.equal(
      (await sql`select count(*)::int n from wallet_transfers where note='VPN'`)[0].n,
      1,
    );
    await assert.rejects(vpn.purchaseVpn("alice", "blocked-switch", "family"), /последние 3 дня/);
    await assert.rejects(vpn.purchaseVpn("bob", "short-balance", "plus"), /Нужно/);
    assert.equal((await sql`select * from vpn_passes where user_id='bob'`).length, 0);
    await sql`update vpn_passes set until_at=now()+interval '3 days' where user_id='alice'`;
    assert.equal((await vpn.purchaseVpn("alice", "allowed-switch", "family")).plan, "family");
    await sql`update vpn_passes set until_at=now()-interval '1 day' where user_id='alice'`;
    assert.equal((await vpn.purchaseVpn("alice", "expired-switch", "base")).plan, "base");
    await assert.rejects(vpn.purchaseVpn("alice", "trial-buy", "trial"), /недоступен/);
    await sql`insert into shop_prices values('vpn',1800,true)`;
    const price = (await vpn.getVpnShowcase()).price;
    assert.equal(price, 1800);
  } finally {
    await db.close();
  }
});
test("VPN plan quotas preserve legacy base and reach subscription headers for plus/family", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    await sql`update vpn_plan set traffic_bytes=123456 where id=1`;
    assert.equal(await vpn.planQuota("base"), 123456);
    assert.equal(await vpn.planQuota("unknown"), 123456);
    process.env.VPN_AGENT_TOKEN = "unit-agent-token";
    await sql`insert into vpn_nodes(id,name,uri,enabled,ping_ms) values('node-fast','Fast','vless://11111111-1111-4111-8111-111111111111@host.test:443',true,20),('node-slow','Slow','vless://22222222-2222-4222-8222-222222222222@host.test:443',true,null)`;
    for (const [plan, total] of [
      ["plus", 300 * 1024 ** 3],
      ["family", 500 * 1024 ** 3],
    ]) {
      await sql`delete from vpn_passes where user_id='alice'`;
      const row = await vpn.purchaseVpn("alice", `quota-${plan}`, plan);
      const res = await vpn.renderVpnSubscription(
        row.token,
        new Request(`https://test/api/vpn/${row.token}`),
      );
      assert.equal(res.status, 200);
      const info = res.headers.get("subscription-userinfo");
      assert.match(info, new RegExp(`^total=${total}; expire=\\d+$`));
      const payload = Buffer.from(await res.text(), "base64").toString("utf8");
      assert.ok(payload.split("\n").includes(`#subscription-userinfo: ${info}`));
      assert.ok(
        (await sql`select last_pull_at from vpn_passes where user_id='alice'`)[0].last_pull_at,
      );
    }
  } finally {
    await db.close();
  }
});

test("Trial requires verification, no historical pass and only one concurrent claim", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    await sql`update vpn_plans set enabled=true,days=2,traffic_bytes=2147483648 where id='trial'`;
    await assert.rejects(vpn.claimTrialFor("unverified", "ip"), /почту/);
    const result = await Promise.allSettled([
      vpn.claimTrialFor("alice", "ip"),
      vpn.claimTrialFor("alice", "ip"),
    ]);
    assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal((await sql`select count(*)::int n from vpn_trials`)[0].n, 1);
    assert.equal((await vpn.getVpnShowcase()).trafficBytes, 2147483648);
    await assert.rejects(vpn.setVpnAutoRenew({ data: true }), /Пробный/);
    await sql`delete from vpn_passes where user_id='alice'`;
    await assert.rejects(vpn.claimTrialFor("alice", "ip"), /использован/);
    await sql`insert into vpn_passes(user_id,token,until_at) values('bob','old-pass-token-000000000000',now()-interval '100 days')`;
    await assert.rejects(vpn.claimTrialFor("bob", "ip"), /использован/);
    for (let i = 0; i < 3; i++) {
      await sql`insert into "user" values(${`trial${i}`},'T',${`t${i}@test`},true)`;
      await vpn.claimTrialFor(`trial${i}`, "shared-ip");
    }
    await sql`insert into "user" values('trial4','T','t4@test',true)`;
    await assert.rejects(vpn.claimTrialFor("trial4", "shared-ip"), /лимит/);
  } finally {
    await db.close();
  }
});
test("Auto renewal keeps current plan and falls back from a disabled plan", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    await vpn.purchaseVpn("alice", "auto-initial", "plus");
    await sql`update vpn_passes set until_at=now()+interval '12 hours',auto_renew=true where user_id='alice'`;
    assert.equal(await vpn.renewDueVpn(), 1);
    assert.equal(
      (await sql`select plan_id from vpn_passes where user_id='alice'`)[0].plan_id,
      "plus",
    );
    await sql`update vpn_passes set until_at=now()+interval '12 hours' where user_id='alice'`;
    await sql`delete from wallet_transfers where id like 'vpn-auto-%'`;
    await sql`update vpn_plans set enabled=false where id='plus'`;
    assert.equal(await vpn.renewDueVpn(), 1);
    assert.equal(
      (await sql`select plan_id from vpn_passes where user_id='alice'`)[0].plan_id,
      "base",
    );
    assert.equal(
      (await sql`select count(*)::int n from vpn_audit where kind='renew-base-fallback'`)[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});

test("Batched agent pull keeps secrets and reports count only deltas", async () => {
  const f = await vpnFixture(),
    { db, sql, vpn } = f;
  try {
    process.env.VPN_AGENT_TOKEN = "unit-agent-token";
    for (let i = 0; i < 50; i++) {
      await sql`insert into "user" values(${`load${i}`},'L',${`l${i}@test`},true)`;
      await sql`insert into vpn_passes(user_id,token,until_at) values(${`load${i}`},${`load-token-000000000000000-${i}`},now()+interval '10 days')`;
    }
    for (let n = 0; n < 3; n++)
      await sql`insert into vpn_nodes(id,name,uri,enabled) values(${`load-node-${n}`},'Load','vless://11111111-1111-4111-8111-111111111111@host.test:443',true)`;
    const call = (nodeId, op, users) =>
      vpn.handleVpnAgent(
        new Request("https://test/api/vpn-agent", {
          method: "POST",
          headers: { authorization: "Bearer unit-agent-token", "content-type": "application/json" },
          body: JSON.stringify({ nodeId, op, users, reach: "up" }),
        }),
      );
    let cold = 0,
      warm = 0;
    for (let n = 0; n < 3; n++) {
      f.resetQueries();
      const first = await (await call(`load-node-${n}`, "pull")).json();
      cold += f.queries();
      assert.equal(first.users.length, 50);
      f.resetQueries();
      const second = await (await call(`load-node-${n}`, "pull")).json();
      warm += f.queries();
      assert.deepEqual(first, second);
    }
    console.log(`VPN 50 users × 3 nodes: cold=${cold}, warm=${warm} SQL queries`);
    const users = Array.from({ length: 50 }, (_, i) => ({
      userId: `load${i}`,
      upload: 1000,
      download: 2000,
    }));
    await call("load-node-0", "report", users); // first snapshot establishes counters
    for (const u of users) {
      u.upload += 100;
      u.download += 200;
    }
    f.resetQueries();
    await call("load-node-0", "report", users);
    const reports = f.queries();
    await call("load-node-0", "report", users); // duplicate must add zero
    assert.equal(
      Number((await sql`select sum(upload_bytes+download_bytes) n from vpn_usage_days`)[0].n),
      15000,
    );
    assert.equal((await sql`select count(*)::int n from vpn_node_events`)[0].n, 1);
    assert.equal(reports, 7);
    console.log(`VPN 50-user report: ${reports} SQL queries`);
    // Reset counters are handled by the existing nextBaseline/counterDelta helpers.
    await call("load-node-0", "report", [{ userId: "load0", upload: 10, download: 20 }]);
    assert.equal(
      Number((await sql`select sum(upload_bytes+download_bytes) n from vpn_usage_days`)[0].n),
      15000,
    );
    assert.equal((await sql`select count(*)::int n from vpn_keys`)[0].n, 150);
    await sql`update vpn_keys set revoked_at=now() where node_id='load-node-0'`;
    const pair = await Promise.all([
      call("load-node-0", "pull").then((r) => r.json()),
      call("load-node-0", "pull").then((r) => r.json()),
    ]);
    assert.deepEqual(pair[0], pair[1]);
    assert.equal((await sql`select count(*)::int n from vpn_keys`)[0].n, 150);
  } finally {
    await db.close();
  }
});

test("Lower device cap preserves devices and blocks new ones; concurrent adds respect cap", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    await vpn.purchaseVpn("alice", "device-initial", "family");
    for (let i = 0; i < 4; i++) await vpn.addVpnDevice({ data: { name: `Device ${i}` } });
    await sql`update vpn_passes set until_at=now()+interval '1 day' where user_id='alice'`;
    await vpn.purchaseVpn("alice", "device-downgrade", "base");
    await assert.rejects(vpn.addVpnDevice({ data: { name: "Extra" } }), /устройств/);
    assert.equal(
      (await sql`select count(*)::int n from vpn_devices where revoked_at is null`)[0].n,
      4,
    );
    await sql`update vpn_devices set revoked_at=now() where user_id='alice'`;
    await sql`update vpn_plans set device_cap=1 where id='base'`;
    const added = await Promise.allSettled([
      vpn.addVpnDevice({ data: { name: "One" } }),
      vpn.addVpnDevice({ data: { name: "Two" } }),
    ]);
    assert.equal(added.filter((r) => r.status === "fulfilled").length, 1);
  } finally {
    await db.close();
  }
});

test('Connect node tokens are scoped; provisioning never re-enables a server disabled later',async()=>{
 const f=await vpnFixture();try{
 process.env.VPN_AGENT_TOKEN='connect-test-master';
 const tokens=load('src/lib/social/connect-token.server.ts',{'node:crypto':crypto});
 for(const id of ['connect-node-a','connect-node-b'])await f.sql`insert into vpn_nodes(id,name,uri,host,protocol,enabled,maintenance,shared_cut) values(${id},'Connect',${'connect-pending://'+id},'connect.example.com','vless',false,true,true)`;
 const call=(nodeId,op,extra={},token=tokens.connectNodeToken('connect-node-a'))=>f.vpn.handleVpnAgent(new Request('https://test/api/vpn-agent',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({nodeId,op,...extra})}));
 assert.equal((await call('connect-node-b','pull')).status,401);
 await call('connect-node-a','report',{users:[{userId:'bob',upload:1000,download:2000}],reach:'up'});
 assert.equal((await f.sql`select count(*)::int n from vpn_counters where node_id='connect-node-a'`)[0].n,0);
 const uri='vless://{secret}@connect.example.com:443?security=reality&pbk=test';
 assert.equal((await call('connect-node-a','provisioned',{uri})).status,409);
 assert.equal((await call('connect-node-a','applied',{ok:true,clients:0})).status,200);
 assert.equal((await call('connect-node-a','provisioned',{uri:uri.replace('connect.example.com','evil.example.com')})).status,400);
 assert.equal((await call('connect-node-a','provisioned',{uri})).status,200);
 let row=(await f.sql`select enabled,maintenance,shared_cut from vpn_nodes where id='connect-node-a'`)[0];assert.equal(row.enabled,true);assert.equal(row.maintenance,false);assert.equal(row.shared_cut,true);
 await f.sql`update vpn_nodes set enabled=false,maintenance=true where id='connect-node-a'`;
 await call('connect-node-a','provisioned',{uri});row=(await f.sql`select enabled,maintenance from vpn_nodes where id='connect-node-a'`)[0];assert.equal(row.enabled,false);assert.equal(row.maintenance,true);
 }finally{await f.db.close();}
});

test("Connect account metadata requires a valid pass or unrevoked device token", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    const pass = await vpn.purchaseVpn("alice", "account-test", "plus");
    const device = (await vpn.addVpnDevice({ data: { name: "Phone" } })).devices[0];
    const account = (token) => vpn.renderVpnAccount(token, new Request("https://vvvion.space"));
    const invalid = await account("unknown-token-1234567890");
    assert.equal(invalid.status, 404);
    assert.equal(invalid.headers.get("cache-control"), "no-store");
    assert.deepEqual(await invalid.json(), { error: "not_found" });
    assert.equal((await account("short")).status, 404);

    await sql`insert into vpn_nodes(id, name, uri, enabled, maintenance)
      values ('enabled', 'Warsaw', 'hysteria2://private@vpn.example', true, false),
             ('disabled', 'Disabled', 'vless://private@vpn.example', false, false),
             ('maintenance', 'Maintenance', 'vless://private@vpn.example', true, true)`;
    const response = await account(pass.token);
    const metadata = {
      version: 1,
      expire: Math.floor(Date.parse(pass.until) / 1000),
      total: 300 * 1024 ** 3,
      used: null,
      nodes: [{ id: "enabled", name: "Warsaw", protocol: "hy2", enabled: true }],
    };
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), metadata);
    assert.deepEqual(await (await account(device.token)).json(), metadata);
    assert.equal((await sql`select count(*)::int n from vpn_pulls`)[0].n, 0);
    assert.equal((await sql`select count(*)::int n from vpn_keys`)[0].n, 0);

    await sql`insert into vpn_counters (user_id, node_id, upload_bytes, download_bytes, baseline_upload, baseline_download)
      values ('alice', 'enabled', 50, 120, 50, 120)`;
    assert.equal((await (await account(pass.token)).json()).used, 0);
    await sql`update vpn_counters set upload_bytes=70,download_bytes=200 where user_id='alice'`;
    assert.equal((await (await account(pass.token)).json()).used, 100);
    await sql`update vpn_counters set download_bytes=${metadata.total + 120} where user_id='alice'`;
    assert.deepEqual((await (await account(pass.token)).json()).nodes, []);
    await sql`delete from vpn_counters where user_id='alice'`;

    await sql`update vpn_devices set revoked_at=now() where id=${device.id}`;
    assert.equal((await account(device.token)).status, 404);
    await sql`update vpn_passes set blocked_at=now() where user_id='alice'`;
    assert.deepEqual((await (await account(pass.token)).json()).nodes, []);
    await sql`update vpn_passes set blocked_at=null, until_at=now()-interval '1 day' where user_id='alice'`;
    const expired = await (await account(pass.token)).json();
    assert.ok(expired.expire < Date.now() / 1000);
    assert.deepEqual(expired.nodes, []);
  } finally {
    await db.close();
  }
});

test("node updates count only subscriptions that can receive nodes", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    await sql`update vpn_plan set traffic_bytes=100 where id=1`;
    await sql`insert into "user" values ('expired', 'E', 'e@test', true), ('quota', 'Q', 'q@test', true)`;
    await sql`insert into vpn_passes (user_id, token, until_at, plan_id, blocked_at)
      values ('alice', 'active-test-pass-00000', now()+interval '1 day', 'base', null),
             ('bob', 'blocked-test-pass-0000', now()+interval '1 day', 'base', now()),
             ('expired', 'expired-test-pass-0000', now()-interval '1 day', 'base', null),
             ('quota', 'quota-test-pass-000000', now()+interval '1 day', 'base', null)`;
    await sql`insert into vpn_counters (user_id, node_id, upload_bytes, download_bytes)
      values ('quota', 'counted', 40, 60)`;
    assert.equal((await vpn.getVpnDesk()).nodeUpdateSubscriptions, 1);
    await sql`update vpn_passes set plan_id='plus' where user_id='quota'`;
    assert.equal((await vpn.getVpnDesk()).nodeUpdateSubscriptions, 2);
  } finally {
    await db.close();
  }
});

test("Connect admin actions stay bound to the selected member and require a pass to pause", async (t) => {
  const { db, sql, vpn } = await vpnFixture();
  t.after(() => db.close());
  await sql`update "user" set email = id || '@example.test'`;
  const bob = await vpn.findVpnUser({ data: { email: "bob@example.test" } });
  assert.equal(bob.userId, "bob");
  assert.equal(bob.hasPass, false);
  const target = { email: bob.email, userId: bob.userId };
  await assert.rejects(vpn.setVpnBlocked({ data: { ...target, blocked: true } }), /нет подписки/);
  assert.equal((await sql`select kind from vpn_audit where user_id = 'bob'`).length, 0);

  const granted = await vpn.grantVpnDays({ data: { ...target, days: 5 } });
  assert.equal(granted.active, true);
  assert.equal(granted.hasPass, true);
  const paused = await vpn.setVpnBlocked({ data: { ...target, blocked: true } });
  assert.equal(paused.blocked, true);
  assert.equal(paused.active, false);

  await sql`update "user" set email = 'bob-new@example.test' where id = 'bob'`;
  await assert.rejects(vpn.setVpnBlocked({ data: { ...target, blocked: false } }), /Найдите его заново/);
  const selectedAgain = await vpn.findVpnUser({ data: { email: "bob-new@example.test" } });
  assert.equal(selectedAgain.blocked, true);
  const resumed = await vpn.setVpnBlocked({ data: { email: selectedAgain.email, userId: selectedAgain.userId, blocked: false } });
  assert.equal(resumed.blocked, false);
  assert.equal(resumed.active, true);
});

test("mobile Connect binds status and each configuration request to the canonical session", async () => {
  const { db, sql, vpn } = await vpnFixture();
  try {
    const aliceKey = "10000000-0000-4000-8000-000000000001";
    const bobKey = "20000000-0000-4000-8000-000000000002";
    const templateKey = "30000000-0000-4000-8000-000000000003";
    await sql`insert into vpn_passes (user_id, token, until_at, plan_id)
      values ('alice', 'alice-private-subscription-token', now()+interval '1 day', 'plus')`;
    await sql`insert into vpn_nodes (id, name, uri, protocol, agent_enrolled, enabled, maintenance)
      values ('node-1', 'Managed', ${"vless://" + templateKey + "@node.example:443?security=tls"}, 'vless', true, true, false),
        ('node-hidden', 'Maintenance', 'hy2://private@other.example:443', 'hy2', false, true, true)`;
    await sql`insert into vpn_keys(id,user_id,node_id,device_id,protocol,secret)
      values ('key-alice','alice','node-1','','vless',${aliceKey}),
             ('key-bob','bob','node-1','','vless',${bobKey})`;

    let sessionReads = 0;
    let signedMirror = false;
    const access = { assertActive: async () => {} };
    const backendHost = load("src/lib/mobile/backend-host.ts", { "node:net": net });
    const http = load("src/lib/mobile/http.server.ts", {
      "./backend-host.ts": backendHost,
      "node:crypto": crypto,
      "node:zlib": { gzipSync: () => { throw new Error("Secret response must not be compressed"); } },
      "@/lib/auth/server": { authConfigured: true, auth: { api: {
        getSession: async ({ headers }) => {
          sessionReads++;
          const bearer = headers.get("authorization");
          if (bearer === "Bearer alice-session") return { user: { id: "alice" } };
          if (bearer === "Bearer bob-session") return { user: { id: "bob" } };
          return headers.get("cookie") === "session=alice" ? { user: { id: "alice" } } : null;
        },
      } } },
      "@/lib/auth/gate-identity.server": { gateIdentityEnabled: () => false },
      "@/lib/db": { getSql: async () => { throw new Error("Mobile idempotency must not store a profile"); } },
      "@/lib/social/access": access,
    });
    const api = load("src/lib/mobile/connect.server.ts", {
      "./backend-host.ts": backendHost,
      "@/lib/social/access": access,
      "@/lib/social/vpn": vpn,
      "@/lib/mirror-identity.server": { mirrorContext: { getStore: () => signedMirror ? { host: "rus.vvvion.space" } : undefined } },
      "@/lib/site-hosts": { MAIN_HOST: "vvvion.space", MAIN_ORIGIN: "https://vvvion.space" },
      "./http.server": http,
    });

    const host = "https://vvvion.space";
    const status = (bearer, origin = host, extra = {}) => api.mobileConnectStatus(new Request(origin + "/api/mobile/v1/connect/status", {
      headers: { ...(bearer && { authorization: "Bearer " + bearer }), ...extra },
    }));
    const config = (bearer, payload = { serverId: "node-1" }, origin = host, extra = {}) =>
      api.mobileConnectConfig(new Request(origin + "/api/mobile/v1/connect/config", {
        method: "POST", body: JSON.stringify(payload), headers: {
          "content-type": "application/json", "x-vvvion-app": "1", origin: host,
          "idempotency-key": "repeat-this-key", "accept-encoding": "gzip",
          ...(bearer && { authorization: "Bearer " + bearer }), ...extra,
        },
      }));
    const expectError = async (operation, code, expected) => {
      const res = await operation;
      assert.equal(res.status, expected);
      assert.match(res.headers.get("cache-control"), /no-store/);
      assert.equal((await res.json()).code, code);
      assert.equal(res.headers.has("location"), false);
    };

    await expectError(config("alice-session", undefined, "https://rus.vvvion.space"), "canonical_required", 403);
    await expectError(status("alice-session", "http://vvvion.space"), "canonical_required", 403);
    await expectError(status("alice-session", host, { "sec-fetch-site": "same-site" }), "canonical_required", 403);
    await expectError(config("alice-session", undefined, host, { origin: "https://rus.vvvion.space" }), "canonical_required", 403);
    await expectError(config("alice-session", undefined, host, { "x-forwarded-host": "rus.vvvion.space" }), "canonical_required", 403);
    signedMirror = true;
    await expectError(config("alice-session"), "canonical_required", 403);
    await expectError(status("alice-session"), "canonical_required", 403);
    signedMirror = false;
    await expectError(config("alice-session", undefined, host, { "x-vvvion-mirror-host": "rus.vvvion.space" }), "canonical_required", 403);
    await expectError(config("alice-session", undefined, host, { "x-vvvion-app": "0" }), "invalid_origin", 403);
    await expectError(status("alice-session", "http://vvvion.space", {
      "x-forwarded-proto": "https", "x-forwarded-for": "127.0.0.1",
    }), "canonical_required", 403);
    assert.equal(sessionReads, 0);

    const requestFromTlsProxy = new Request("http://vvvion.space/api/mobile/v1/connect/status", {
      headers: { host: "vvvion.space", "x-forwarded-proto": "https" },
    });
    Object.defineProperty(requestFromTlsProxy, "runtime", { value: { node: { req: { socket: { remoteAddress: "127.0.0.1" } } } } });
    await expectError(api.mobileConnectStatus(requestFromTlsProxy), "unauthorized", 401);
    await expectError(status(null), "unauthorized", 401);
    await expectError(config(null), "unauthorized", 401);
    await expectError(config("invalid", undefined, host, { cookie: "session=alice" }), "unauthorized", 401);

    const backend = "https://backend.vvvion.space";
    await expectError(status(null, backend, { cookie: "session=alice" }), "unauthorized", 401);
    await expectError(config("invalid", undefined, backend, { cookie: "session=alice" }), "unauthorized", 401);
    await expectError(config("alice-session", undefined, backend, { origin: backend }), "canonical_required", 403);
    await expectError(status("alice-session", backend, { "sec-fetch-site": "same-site" }), "canonical_required", 403);
    assert.equal((await status("alice-session", backend)).status, 200);
    const aliasConfig = await config("alice-session", undefined, backend);
    assert.equal(aliasConfig.status, 200);
    assert.match(aliasConfig.headers.get("cache-control"), /no-store/);
    assert.equal(aliasConfig.headers.has("set-cookie"), false);
    assert.match(Buffer.from((await aliasConfig.json()).profileBase64, "base64").toString(), new RegExp(aliceKey));
    // The successful issuance above legitimately writes one pull record.
    await sql`delete from vpn_pulls`;

    const noPass = await (await status("bob-session")).json();
    assert.deepEqual(noPass, { status: "missing", plan: null, expiresAt: null, quota: null, servers: [] });
    await expectError(config("bob-session", { serverId: "node-1", userId: "alice" }), "bad_request", 400);
    await expectError(config("bob-session", { serverId: "node-1", token: "alice-private-subscription-token" }), "bad_request", 400);
    await expectError(config("bob-session"), "subscription_missing", 403);
    await expectError(config("alice-session", { serverId: "node-hidden" }), "server_unavailable", 404);
    assert.deepEqual(await sql`select * from vpn_pulls`, []);

    const view = await status("alice-session");
    const statusText = await view.text();
    assert.match(view.headers.get("cache-control"), /no-store/);
    assert.doesNotMatch(statusText, /subscription-token|private@|node\.example|000000000001|profile|uri/i);
    const account = JSON.parse(statusText);
    assert.equal(account.status, "active");
    assert.equal(account.plan.id, "plus");
    assert.equal(account.quota.limitBytes, 300 * 1024 ** 3);
    assert.equal(account.quota.usedBytes, null);
    assert.equal(account.quota.remainingBytes, null);
    assert.deepEqual(account.servers, [{ id: "node-1", name: "Managed", protocol: "vless" }]);

    const issued = await config("alice-session");
    assert.equal(issued.status, 200);
    assert.equal(issued.headers.get("cache-control"), "private, no-store");
    assert.equal(issued.headers.has("content-encoding"), false);
    const body = await issued.json();
    const profile = Buffer.from(body.profileBase64, "base64").toString("utf8");
    assert.equal(body.format, "vvvion-subscription-base64");
    assert.equal(body.credentialExpiresAt, null);
    assert.equal(body.credentialScope, "account");
    assert.equal(body.subscriptionExpiresAt, account.expiresAt);
    assert.match(profile, new RegExp("vless://" + aliceKey + "@"));
    assert.doesNotMatch(profile, new RegExp(bobKey + "|" + templateKey));
    await sql`update vpn_nodes set uri=${"vless://" + templateKey + "@node.example:443?sni={secret}"} where id='node-1'`;
    await expectError(config("alice-session"), "config_unavailable", 409);

    await sql`insert into vpn_counters (user_id,node_id,upload_bytes,download_bytes)
      values ('alice','node-1',100,200)`;
    const updated = await (await status("alice-session")).json();
    assert.equal(updated.quota.remainingBytes, 300 * 1024 ** 3 - 300);
    await sql`update vpn_counters set upload_bytes=${300 * 1024 ** 3} where user_id='alice'`;
    await expectError(config("alice-session"), "quota_exhausted", 403);
    await sql`update vpn_passes set until_at=now()-interval '1 second' where user_id='alice'`;
    await expectError(config("alice-session"), "subscription_expired", 403);
    const expired = await (await status("alice-session")).json();
    assert.equal(expired.status, "expired");
    assert.deepEqual(expired.servers, []);
    const pulls = await sql`select user_id from vpn_pulls`;
    assert.deepEqual(pulls, [{ user_id: "alice" }]);
  } finally {
    await db.close();
  }
});
