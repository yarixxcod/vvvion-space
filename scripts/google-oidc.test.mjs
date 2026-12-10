import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";
import ts from "typescript";

test("direct Google flow requires a mailbox code before creating a user and preserves account identity", async (t) => {
  const saved = process.env;
  process.env = { ...saved, DATABASE_URL: "", PGLITE_DATA_DIR: "memory", REGIONAL_MIRROR_ENABLED: "false" };
  t.after(() => { process.env = saved; });
  const root = new URL("../", import.meta.url);
  const migrations = new URL("migrations/", root);
  const fixtures = Object.fromEntries(readdirSync(migrations).filter((name) => name.endsWith(".sql"))
    .map((name) => ["/migrations/" + name, readFileSync(new URL(name, migrations), "utf8")]));
  const hooks = registerHooks({
    resolve(spec, context, nextResolve) {
      if (spec.startsWith("@/")) spec = new URL("src/" + spec.slice(2), root).href;
      if (spec.startsWith("file:") || spec.startsWith(".")) {
        const url = new URL(spec, context.parentURL);
        if (existsSync(fileURLToPath(url) + ".ts")) spec = url.href + ".ts";
      }
      return nextResolve(spec, context);
    },
    load(url, context, nextLoad) {
      if (url === new URL("src/lib/db.ts", root).href) {
        const source = readFileSync(new URL(url), "utf8").replace(
          /import\.meta\.glob\("\/migrations\/\*\.sql", \{[^}]+\}\)/,
          "(" + JSON.stringify(fixtures).replace(/[$]/g, "$$$$") + ")",
        );
        return { format: "module-typescript", shortCircuit: true, source };
      }
      if (url === new URL("src/lib/auth/pglite-dialect.ts", root).href) {
        const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        }).outputText;
        return { format: "module", shortCircuit: true, source };
      }
      return nextLoad(url, context);
    },
  });
  t.after(() => hooks.deregister());
  const { getSql, getPglite } = await import("../src/lib/db.ts");
  const { pgliteDialect } = await import("../src/lib/auth/pglite-dialect.ts");
  const { vvvionGoogle } = await import("../src/lib/auth/google-oidc.server.ts");
  const { mirrorContext } = await import("../src/lib/mirror-identity.server.ts");
  const mail = [];
  let exchanges = 0;
  let identity = { subject: "google-fixture-1", email: "fixture@example.org", name: "Test User" };
  const plugin = vvvionGoogle({
    clientId: "test-client", clientSecret: "fake-client-secret", mailKey: "this-key-is-only-for-a-test-fixture",
    audience: { mode: "pilot", emails: new Set(["fixture@example.org", "existing@example.org", "pending@example.org"]) },
  }, {
    exchange: async () => { exchanges++; return identity; },
    deliver: async (message) => { mail.push(message); },
  });
  const main = "https://vvvion.space";
  const auth = betterAuth({
    baseURL: main, secret: "not-a-real-secret-used-only-in-test-fixture-123",
    database: { dialect: pgliteDialect(() => getPglite()), type: "postgres" },
    plugins: [bearer(), plugin],
    user: { additionalFields: { legalVersionId: { type: "string", fieldName: "legal_version_id", required: false, input: false } } },
  });
  const path = "/api/auth/vvvion-google/";
  const call = (suffix, { body, jar = "", host = main, origin = host } = {}) => auth.handler(new Request(host + path + suffix, {
    method: body ? "POST" : "GET",
    headers: { ...(body ? { origin, "content-type": "application/json" } : {}), ...(jar ? { cookie: jar } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }));
  const jarOf = (response) => response.headers.getSetCookie().find((str) => str.startsWith("__Host-vvvion-google-oidc="))?.split(";")[0] ?? "";

  const mirror = "https://rus.vvvion.space";
  assert.deepEqual(await (await call("status", { host: mirror })).json(), { available: false });
  assert.deepEqual(await (await mirrorContext.run({ host: "rus.vvvion.space", ip: "", country: "RU" }, () => call("status"))).json(), { available: false });
  assert.equal((await call("start", { origin: mirror, body: { register: true, legal: null } })).status, 403);

  async function start(register) {
    const response = await call("start", { body: { register, legal: null, next: "/?place=feed" } });
    assert.equal(response.status, 200, await response.clone().text());
    const { url } = await response.json();
    const target = new URL(url);
    assert.equal(target.origin, "https://accounts.google.com");
    assert.equal(target.searchParams.get("code_challenge_method"), "S256");
    assert.ok(target.searchParams.get("nonce"));
    assert.equal(target.searchParams.get("redirect_uri"), main + path + "callback");
    const jar = jarOf(response);
    assert.ok(jar);
    return { jar, callback: "callback?code=fixture&state=" + target.searchParams.get("state") };
  }

  const db = await getSql();
  t.after(async () => { await (await getPglite()).close(); });
  const original = identity;
  identity = { subject: "google-fixture-outsider", email: "outsider@example.org", name: "Outside Pilot" };
  const outsider = await start(true);
  const deniedPilot = await call(outsider.callback, { jar: outsider.jar });
  assert.equal(deniedPilot.headers.get("location"), main + "/login?google=pilot");
  assert.doesNotMatch(deniedPilot.headers.get("set-cookie") || "", /session_token=/);
  assert.equal(mail.length, 0);
  assert.equal((await db`select id from "user" where email = ${identity.email}`).length, 0);
  identity = original;
  exchanges = 0;
  const first = await start(true);
  const callback = await call(first.callback, { jar: first.jar });
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get("location"), main + "/login?google=verify");
  assert.equal(callback.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(callback.headers.get("set-cookie") || "", /session_token=/);
  assert.equal(exchanges, 1);
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to, identity.email);
  assert.equal((await db`select id from "user" where email = ${identity.email}`).length, 0);
  assert.equal((await call(first.callback, { jar: first.jar })).headers.get("location"), main + "/login?google=restart");
  assert.equal(exchanges, 1);
  assert.equal((await call("resend", { jar: first.jar, body: {} })).status, 429);
  assert.equal(mail.length, 1);
  const code = /Код: (\d{3}) (\d{3})/.exec(mail[0].text).slice(1).join("");
  const wrong = code === "000000" ? "000001" : "000000";
  assert.equal((await call("verify", { jar: first.jar, body: { code: wrong } })).status, 400);
  const confirmed = await call("verify", { jar: first.jar, body: { code } });
  assert.equal(confirmed.status, 200, await confirmed.clone().text());
  assert.deepEqual(await confirmed.json(), { next: "/?place=feed" });
  assert.match(confirmed.headers.get("set-cookie") || "", /session_token=/);
  assert.equal(confirmed.headers.get("set-auth-token"), null);
  const [person] = await db`select id, "emailVerified" as verified from "user" where email = ${identity.email}`;
  assert.equal(person.verified, true);
  assert.equal((await call("verify", { jar: first.jar, body: { code } })).status, 400);

  const returning = await start(false);
  const login = await call(returning.callback, { jar: returning.jar });
  assert.equal(login.status, 302);
  assert.equal(login.headers.get("location"), main + "/?place=feed");
  assert.match(login.headers.get("set-cookie") || "", /session_token=/);
  assert.equal(login.headers.get("set-auth-token"), null);
  assert.equal(mail.length, 1);
  assert.deepEqual(await db`select "userId" as id from account where "providerId" = 'vvvion-google' and "accountId" = ${identity.subject}`, [{ id: person.id }]);

  identity = { subject: "google-fixture-existing", email: "existing@example.org", name: "Provider Name" };
  await db`insert into "user" (id, email, name, "emailVerified", "createdAt", "updatedAt")
    values ('original-user', ${identity.email}, 'Original Name', true, now(), now())`;
  const link = await start(false);
  assert.equal((await call(link.callback, { jar: link.jar })).headers.get("location"), main + "/login?google=verify");
  const linkedCode = /Код: (\d{3}) (\d{3})/.exec(mail[1].text).slice(1).join("");
  assert.equal((await call("verify", { jar: link.jar, body: { code: linkedCode } })).status, 200);
  assert.deepEqual(await db`select id, name from "user" where email = ${identity.email}`, [{ id: "original-user", name: "Original Name" }]);
  assert.deepEqual(await db`select "userId" as id from account where "providerId" = 'vvvion-google' and "accountId" = ${identity.subject}`, [{ id: "original-user" }]);

  identity = { subject: "google-fixture-unverified", email: "pending@example.org", name: "Other Name" };
  await db`insert into "user" (id, email, name, "emailVerified", "createdAt", "updatedAt")
    values ('unverified-user', ${identity.email}, 'Unverified Name', false, now(), now())`;
  const conflict = await start(true);
  assert.equal((await call(conflict.callback, { jar: conflict.jar })).headers.get("location"), main + "/login?google=verify");
  const conflictCode = /Код: (\d{3}) (\d{3})/.exec(mail[2].text).slice(1).join("");
  const denied = await call("verify", { jar: conflict.jar, body: { code: conflictCode } });
  assert.equal(denied.status, 409);
  assert.doesNotMatch(denied.headers.get("set-cookie") || "", /session_token=/);
  assert.equal((await db`select 1 from account where "providerId" = 'vvvion-google' and "accountId" = ${identity.subject}`).length, 0);
});
