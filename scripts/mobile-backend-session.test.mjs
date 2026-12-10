import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

test("native backend reads the existing canonical Better Auth session via Bearer; revocation is honored", async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DATA_DIR = "memory";
  process.env.VITE_AUTH_ENABLED = "true";
  process.env.BETTER_AUTH_URL = "https://vvvion.space";

  const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { auth, SESSION_TOKEN_COOKIE } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
    const { mobileActor } = await vite.ssrLoadModule("/src/lib/mobile/http.server.ts");
    const context = await auth.$context;
    const user = await context.internalAdapter.createUser({ email: "native-host@example.test", name: "Native test" });
    const session = await context.internalAdapter.createSession(user.id);
    const alias = "https://backend.vvvion.space/api/mobile/v1/me";
    const authorization = "Bearer " + session.token;
    const kernel = (headers, url = alias) => mobileActor(new Request(url, { headers }));

    assert.equal((await kernel({ authorization, host: "backend.vvvion.space" }))?.id, user.id);
    assert.equal((await kernel({ authorization }, "https://vvvion.space/api/mobile/v1/me"))?.id, user.id);
    assert.equal(await kernel({ cookie: SESSION_TOKEN_COOKIE + "=" + session.token }), null);
    assert.equal(await kernel({ authorization: "Bearer nonexistent" }), null);
    await context.internalAdapter.deleteSession(session.token);
    assert.equal(await kernel({ authorization }), null);
  } finally {
    await vite.close();
  }
});
