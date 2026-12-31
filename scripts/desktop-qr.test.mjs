import assert from "node:assert/strict";
import { createServer } from "vite";
delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.VITE_AUTH_ENABLED = "true";
process.env.BETTER_AUTH_URL = "http://localhost:8080";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser({ email: "mobile-qr-test@example.test", emailVerified: true, name: "Тест QR" });
  const session = await ctx.internalAdapter.createSession(user.id);
  const origin = "http://localhost:8080";
  const windows = { origin, "user-agent": "Mozilla/5.0 VVVionDesktop/0.4.4" };
  const call = (action, body, headers = windows) => auth.handler(new Request(origin + "/api/auth/desktop-qr/" + action, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  }));
  assert.equal((await call("start", {}, { ...windows, origin: "https://example.test" })).status, 403);
  const mobile = { authorization: "Bearer " + session.token };
  const start = await call("start", {});
  const challenge = await start.json();
  assert.equal(start.status, 200, JSON.stringify(challenge));
  const { code, proof, displayCode } = challenge;
  assert.equal((await call("poll", { code, proof: code })).status, 404);
  assert.deepEqual(await (await call("poll", { code, proof })).json(), { status: "pending" });
  assert.equal((await call("approve", { code, displayCode }, {})).status, 401);
  assert.equal((await call("approve", { code, displayCode }, { ...mobile, cookie: "test=1", origin })).status, 401);
  const inspect = await call("inspect", { code }, mobile);
  assert.deepEqual(await inspect.json(), { displayCode, accountName: "Тест QR", device: "VVVion" });
  const chrome = { origin, "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" };
  const web = await (await call("start", {}, chrome)).json();
  assert.equal((await (await call("inspect", { code: web.code }, mobile)).json()).device, "Chrome, Windows");
  assert.equal((await call("start", {}, { "user-agent": chrome["user-agent"] })).status, 403);
  assert.equal((await call("approve", { code, displayCode: displayCode === "111111" ? "222222" : "111111" }, mobile)).status, 404);
  const approvals = await Promise.all([call("approve", { code, displayCode }, mobile), call("approve", { code, displayCode }, mobile)]);
  assert.deepEqual(approvals.map((r) => r.status).sort(), [200, 404]);
  const responses = await Promise.all([call("poll", { code, proof }), call("poll", { code, proof })]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 404]);
  const response = responses.find((r) => r.ok);
  assert.deepEqual(await response.json(), { status: "signed-in" });
  assert.equal(response.headers.get("set-auth-token"), null);
  const cookies = response.headers.getSetCookie();
  const cookie = cookies.find((entry) => entry.startsWith("__Host-grok-auth.session_token="));
  assert.match(cookie || "", /HttpOnly/i);
  const desktop = await auth.api.getSession({ headers: new Headers({ cookie: cookie.split(";")[0], host: "localhost:8080" }) });
  assert.equal(desktop.user.id, user.id);
  assert.notEqual(desktop.session.id, session.id);
  const revoked = await (await call("start", {})).json();
  assert.equal((await call("approve", { code: revoked.code, displayCode: revoked.displayCode }, mobile)).status, 200);
  await ctx.internalAdapter.deleteSession(session.token);
  assert.equal((await call("poll", { code: revoked.code, proof: revoked.proof })).status, 404);
  const expired = await (await call("start", {})).json();
  const sql = await getSql();
  await sql`update desktop_qr_challenges set expires_at = now() - interval '1 second'`;
  assert.equal((await call("poll", { code: expired.code, proof: expired.proof })).status, 404);
  console.log("QR proof, concurrent approval, single-use redemption, session revocation and expiry passed");
} finally {
  await vite.close();
}
