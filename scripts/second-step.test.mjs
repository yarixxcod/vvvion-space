import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "vite";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.VITE_AUTH_ENABLED = "true";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
process.env.ALTCHA_HMAC_KEY = "second-step-test-altcha-second-step-test";
process.env.BETTER_AUTH_SECRET = "second-step-test-secret-second-step-test";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { issueChallenge } = await vite.ssrLoadModule("/src/lib/security/captcha.server.ts");
  const second = await vite.ssrLoadModule("/src/lib/auth/second-step.server.ts");
  const { codeAt, slotOf } = await vite.ssrLoadModule("/src/lib/auth/totp.ts");
  const ctx = await auth.$context;
  const origin = "http://localhost:8080", email = "second@example.test", password = "correct horse";
  const user = await ctx.internalAdapter.createUser({ email, emailVerified: true, name: "Второй шаг" });
  await ctx.internalAdapter.linkAccount({ userId: user.id, accountId: user.id, providerId: "credential", password: await ctx.password.hash(password) });
  const proof = async () => {
    const task = await issueChallenge();
    for (let number = 0; ; number++) if (createHash("sha256").update(task.salt + number).digest("hex") === task.challenge)
      return Buffer.from(JSON.stringify({ algorithm: "SHA-256", challenge: task.challenge, number, salt: task.salt, signature: task.signature })).toString("base64");
  };
  const post = (path, body, headers = {}) => auth.handler(new Request(`${origin}/api/auth/${path}`, { method: "POST", headers: { "content-type": "application/json", origin, ...headers }, body: JSON.stringify(body) }));
  const enter = async (headers = {}) => post("sign-in/email", { email, password }, { "x-captcha": await proof(), ...headers });
  const live = (res) => res.headers.getSetCookie().filter((line) => /session_(token|data)=[^;]/.test(line) && !/max-age=0/i.test(line));
  /** The last word about a cookie is what a browser keeps. */
  const kept = (res) => { const jar = new Map(); for (const line of res.headers.getSetCookie()) { const [pair] = line.split(";"), at = pair.indexOf("="); jar.set(pair.slice(0, at), /max-age=0/i.test(line) ? "" : pair.slice(at + 1)); } return jar; };

  const plain = await enter();
  assert.equal(plain.status, 200);
  assert.ok(live(plain).length, "without the second step the password is enough");

  const { secret } = await second.startApp(user.id, password);
  const slot = slotOf(Date.now());
  await second.confirmApp(user.id, codeAt(secret, slot - 1));
  const sql = await getSql();
  await sql`delete from session where "userId" = ${user.id}`;

  const held = await enter();
  const answer = await held.json();
  assert.equal(held.status, 200);
  assert.equal(answer.secondStep, true);
  assert.deepEqual(answer.ways, ["app", "spare"]);
  assert.equal(answer.user, undefined);
  assert.equal(answer.token, undefined);
  assert.equal(held.headers.get("set-auth-token") || null, null);
  for (const [name, value] of kept(held)) if (/session_/.test(name)) assert.equal(value, "", `${name} must not stay`);
  assert.equal((await sql`select 1 from session where "userId" = ${user.id}`).length, 0);

  assert.equal((await post("second-step/pass", { ticket: answer.ticket, way: "app", code: "000000" })).status, 400);
  assert.equal((await post("second-step/pass", { ticket: answer.ticket, way: "app", code: codeAt(secret, slot) }, { origin: "https://evil.example" })).status, 403);
  const passed = await post("second-step/pass", { ticket: answer.ticket, way: "app", code: codeAt(secret, slot), trust: true });
  assert.equal(passed.status, 200, await passed.clone().text());
  const jar = kept(passed), cookie = `__Host-grok-auth.session_token=${jar.get("__Host-grok-auth.session_token")}`;
  assert.equal((await auth.api.getSession({ headers: new Headers({ cookie, host: "localhost:8080" }) })).user.id, user.id);
  assert.equal((await post("second-step/pass", { ticket: answer.ticket, way: "app", code: codeAt(secret, slot + 1) })).status, 400, "a ticket opens once");

  const trusted = await enter({ cookie: `__Host-vvvion.trust=${jar.get("__Host-vvvion.trust")}` });
  assert.ok(live(trusted).length, "a remembered device goes straight in");
  assert.equal((await trusted.json()).secondStep, undefined);

  // A code by mail opens the first door only.
  const { hashCode } = { hashCode: (purpose, code) => createHash("sha256").update(`${process.env.BETTER_AUTH_SECRET}:${purpose}:${email}:${code}`).digest("hex") };
  await sql`insert into mail_codes (id, email, user_id, purpose, code_hash, expires_at) values ('m1', ${email}, ${user.id}, 'login', ${hashCode("login", "123456")}, now() + interval '5 minutes')`;
  const byMail = await post("mail-in/finish", { email, code: "123456" });
  assert.equal(byMail.status, 200, await byMail.clone().text());
  assert.deepEqual((await byMail.json()).ways, ["app", "spare"]);
  assert.equal(live(byMail).length, 0);
  console.log("Second step: the password alone gives no session; code, ticket, trusted device and sign-in by mail passed.");
} finally {
  await vite.close();
}
