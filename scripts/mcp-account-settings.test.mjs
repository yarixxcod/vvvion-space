import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.MCP_TOKEN_KEY = "isolated-fixture-mcp-key-not-for-deployment";
const vite = await createServer({
  configFile: false,
  appType: "custom",
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { changeAccountMcp, listAccountMcp, loadAccountMcp } = await vite.ssrLoadModule("/src/lib/ai/mcp-settings.server.ts");
  const { openMcpToken, sealMcpToken, normalizeMcpToken } = await vite.ssrLoadModule("/src/lib/ai/mcp-credentials.server.ts");
  const first = "mcp-owner";
  const second = "mcp-other";
  const endpoint = "https://tools.example.com/mcp";
  const token = "example_fixture-bearer.ABC-1";
  const replacement = "fixture-new-credential";
  const sql = await getSql();
  for (const id of [first, second]) await sql`insert into "user" (id, name, email, "emailVerified") values (${id}, ${id}, ${id + "@example.test"}, true)`;

  const sealed = sealMcpToken(token, first, endpoint);
  assert.notEqual(sealed, sealMcpToken(token, first, endpoint));
  assert.equal(openMcpToken(sealed, first, endpoint), token);
  assert.throws(() => openMcpToken(sealed, second, endpoint));
  assert.throws(() => openMcpToken(sealed, first, endpoint + "/different-path"));
  assert.throws(() => normalizeMcpToken("invalid\r\nheader"), /MCP_INVALID_TOKEN/);

  let probeFailure = false;
  let tools = { tools: ["read", "write"], readOnlyTools: ["read"] };
  const probes = [];
  const fixture = async (endpoint, options) => {
    probes.push([endpoint, options.actorId]);
    if (probeFailure) throw new Error("remote opaque error");
    return tools;
  };
  const change = (actor, input, fn = fixture) => changeAccountMcp(actor, input, new AbortController().signal, fn);
  const item = (rows) => rows[0];
  const update = (row, fields = {}) => ({ action: "update", id: row.id, revision: row.revision, enabled: true, mode: "always", enabledTools: ["read", "write"], ...fields });
  const refresh = (row, fields = {}) => ({ action: "refresh", id: row.id, revision: row.revision, ...fields });
  await assert.rejects(change(first, { action: "add", endpoint: endpoint + "?token=hidden", label: "Invalid", token }), /MCP_INVALID_ENDPOINT/);
  assert.equal(probes.length, 0);

  let row = item(await change(first, { action: "add", endpoint, label: "Example", token }));
  assert.deepEqual(probes[0], [{ url: endpoint, bearerToken: token }, first]);
  assert.equal(row.authenticated, true);
  assert.equal(row.status, "ready");
  assert.equal(JSON.stringify(row).includes(token), false);
  assert.deepEqual(row.enabledTools, ["read"], "a new connection works at once with its reading tools");
  assert.equal((await loadAccountMcp(first)).length, 1);
  assert.deepEqual(await listAccountMcp(second), []);
  await assert.rejects(change(second, update(row)), /MCP_CONFLICT/);
  await assert.rejects(change(second, refresh(row, { token: replacement })), /MCP_CONFLICT/);
  assert.equal(probes.length, 1);

  const stale = row;
  row = item(await change(first, update(row)));
  assert.deepEqual(row.enabledTools, ["read"]);
  assert.deepEqual(await loadAccountMcp(first), [{ url: endpoint, mode: "always", label: "Example", bearerToken: token, enabledTools: ["read"] }]);
  await assert.rejects(change(first, update(stale)), /MCP_CONFLICT/);
  const [stored] = await sql`select credential from mcp_account_servers where user_id = ${first}`;
  assert.ok(!stored.credential.includes(token));
  assert.equal(openMcpToken(stored.credential, first, endpoint), token);

  probeFailure = true;
  await assert.rejects(change(first, refresh(row, { token: replacement })), /^Error: MCP_PROBE_FAILED$/);
  assert.equal(item(await listAccountMcp(first)).revision, row.revision);
  assert.equal(item(await loadAccountMcp(first)).bearerToken, token);
  await assert.rejects(change(first, refresh(row)), /^Error: MCP_PROBE_FAILED$/);
  row = item(await listAccountMcp(first));
  assert.equal(row.status, "error");
  assert.deepEqual(await loadAccountMcp(first), []);

  probeFailure = false;
  row = item(await change(first, refresh(row, { token: replacement })));
  assert.equal(row.status, "ready");
  assert.deepEqual(row.enabledTools, ["read"]);
  tools = { tools: ["read", "new", "silent"], readOnlyTools: ["new"], unmarkedTools: ["silent"] };
  row = item(await change(first, refresh(row)));
  assert.deepEqual(row.readOnlyTools, ["new"]);
  row = item(await change(first, update(row, { enabledTools: ["read", "new"] })));
  assert.deepEqual(row.enabledTools, ["new"], "a tool marked as writing cannot be switched on");
  row = item(await change(first, update(row, { enabledTools: ["new", "silent"] })));
  assert.deepEqual(row.enabledTools, ["new", "silent"]);
  assert.equal(item(await loadAccountMcp(first)).bearerToken, replacement);

  await assert.rejects(change(second, { action: "remove", id: row.id, revision: row.revision }), /MCP_CONFLICT/);
  assert.deepEqual(await change(first, { action: "remove", id: row.id, revision: row.revision }), []);
  for (let i = 0; i < 8; i += 1) await change(second, { action: "add", label: "", endpoint: endpoint + "/" + i });
  await assert.rejects(change(second, { action: "add", label: "", endpoint }), /MCP_LIMIT/);
  assert.equal((await listAccountMcp(second)).length, 8);
  await sql`delete from "user" where id = ${second}`;
  assert.equal((await listAccountMcp(second)).length, 0);
  console.log("MCP settings: account isolation, credential binding, probe/refresh, revision conflicts, allowlisting and capacity passed");
} finally {
  await vite.close();
}
