import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import "./alias-register.mjs";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";

const { makeMcpTransport, mcpUrlShape } = await import("../src/lib/ai/mcp.server.ts");
const fixtureTransport = (options) => makeMcpTransport({
  cacheRead: async () => undefined,
  cacheWrite: async () => undefined,
  ...options,
});
const endpoint = (name, options = {}) => ({ url: `https://${name}.example.com/mcp`, ...options });
const readTool = (name) => ({ name, description: "Read an authorized record", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } });

function transport({ catalogs = {}, onRequest } = {}) {
  const requests = [];
  const send = async (url, init, policy) => {
    const req = JSON.parse(init.body);
    const fields = {
      url, method: req.method, id: req.id, params: req.params,
      bearer: init.headers.get("authorization"), session: init.headers.get("mcp-session-id"),
      version: init.headers.get("mcp-protocol-version"), redirects: policy.hops,
    };
    requests.push(fields);
    const json = (result, options = {}) => Response.json({ jsonrpc: "2.0", id: req.id, result }, options);
    const customized = await onRequest?.(fields, json);
    if (customized) return customized;
    if (req.method === "initialize") return json({ protocolVersion: "2025-06-18" }, {
      headers: { "mcp-session-id": `session-${requests.filter((r) => r.method === "initialize").length}` },
    });
    if (req.method === "notifications/initialized") return new Response(null, { status: 204 });
    if (req.method === "tools/list") return json({ tools: catalogs[url] || [readTool("read")] });
    if (req.method === "tools/call") return json({ content: [{ type: "text", text: "result" }] });
    throw new Error("Unexpected method");
  };
  return { send, requests };
}

test("MCP gives every server a fair share; contains description and source without merging tool names", async () => {
  const entries = ["one", "two", "three", "four"].map((hostname) => endpoint(hostname, { label: `Name: ${hostname}` }));
  const { send, requests } = transport({
    catalogs: Object.fromEntries(entries.map(({ url }) => [url, ["a-b", "a_b", ...Array.from({ length: 12 }, (_, i) => `read${i}`)].map(readTool)])),
  });
  const api = fixtureTransport({ send });
  const pack = await api.prepareMcp(entries);
  assert.deepEqual(requests.slice(0, 4).map(({ method }) => method), Array(4).fill("initialize"));
  assert.equal(pack.tools.length, 32);
  assert.equal(new Set(pack.tools.map((tool) => tool.function.name)).size, 32);
  assert.equal(pack.sourceFor(pack.tools[8].function.name), "Name: two");
  assert.equal(pack.tools[0].function.description, "Read an authorized record");
  assert.ok(requests.every(({ redirects }) => redirects === 0));
});

test("signed-in MCP catalog and sessions remain account and credential-scoped; refresh is explicit", async () => {
  const { send, requests } = transport();
  const api = fixtureTransport({ send });
  const original = endpoint("remote", { bearerToken: "own-token", enabledTools: ["read"] });
  const a = { actorId: "user-a" };
  const b = { actorId: "user-b" };
  const mcpA = await api.prepareMcp([original], a);
  assert.equal(await mcpA.invoke(mcpA.tools[0].function.name, { b: 2, a: 1 }), "result");
  assert.equal(await mcpA.invoke(mcpA.tools[0].function.name, { a: 1, b: 2 }), "result");
  await api.prepareMcp([original], a);
  await api.prepareMcp([original], b);
  await api.prepareMcp([{ ...original, bearerToken: "rotated-token" }], a);
  await api.listPublicTools(original, a);
  assert.equal(requests.filter(({ method }) => method === "initialize").length, 3);
  assert.equal(requests.filter(({ method }) => method === "tools/list").length, 4);
  assert.equal(requests.filter(({ method }) => method === "tools/call").length, 1);
  assert.ok(requests.filter(({ method }) => method === "initialize").every(({ session, version }) => session === null && version === null));
  assert.deepEqual(requests.filter(({ method }) => method === "tools/list").map(({ session }) => session), ["session-1", "session-2", "session-3", "session-1"]);
  assert.ok(requests.filter(({ method }) => method !== "initialize").every(({ version }) => version === "2025-06-18"));
  assert.equal(requests.filter(({ bearer }) => bearer === "Bearer rotated-token").length, 3);
});

test("MCP durable cache is per actor and credential and stores neither token nor session ID", async () => {
  const secret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = "mcp-test-only-cache-key";
  try {
    const { send, requests } = transport();
    const rows = new Map();
    const cacheRead = async (actor, scope) => rows.get(JSON.stringify([actor, scope]));
    const cacheWrite = async (actor, scope, value) => { rows.set(JSON.stringify([actor, scope]), value); };
    const options = { send, cacheRead, cacheWrite };
    const saved = endpoint("saved", { bearerToken: "server-token", enabledTools: ["read"] });
    await makeMcpTransport(options).prepareMcp([saved], { actorId: "first" });
    const restored = await makeMcpTransport(options).prepareMcp([saved], { actorId: "first" });
    assert.equal(requests.length, 3);
    assert.equal(restored.tools.length, 1);
    await makeMcpTransport(options).prepareMcp([{ ...saved, bearerToken: "rotated" }], { actorId: "first" });
    await makeMcpTransport(options).prepareMcp([saved], { actorId: "second" });
    assert.equal(requests.length, 9);
    assert.doesNotMatch(JSON.stringify([...rows]), /server-token|session-\d|saved\.example\.com/);
  } finally {
    if (secret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = secret;
  }
});

test("MCP only exposes enabled, annotated read-only tools and won't send a token without an actor or exact URL", async () => {
  const saved = endpoint("allowlist", { enabledTools: ["good", "uncertain", "dangerous"] });
  const { send, requests } = transport({
    catalogs: { [saved.url]: [readTool("good"), readTool("unselected"),
      { ...readTool("uncertain"), annotations: undefined },
      { ...readTool("dangerous"), annotations: { readOnlyHint: true, destructiveHint: true } }] },
  });
  const api = fixtureTransport({ send });
  const probe = await api.listPublicTools(saved);
  assert.deepEqual(probe, { tools: ["good", "unselected", "uncertain", "dangerous"], readOnlyTools: ["good", "unselected"], unmarkedTools: ["uncertain"] });
  const pack = await api.prepareMcp([saved]);
  assert.equal(pack.tools.length, 1);
  assert.match(pack.tools[0].function.name, /_good_/);
  const owned = await api.prepareMcp([saved], { actorId: "owner" });
  assert.deepEqual(owned.tools.map((tool) => tool.function.name.split("_")[1]), ["good", "uncertain"], "an unmarked tool runs only for the account that chose it");
  assert.match(await pack.invoke("missing", {}), /не разрешён/);
  const before = requests.length;
  assert.equal(await api.prepareMcp([{ ...saved, bearerToken: "secret" }]), null);
  assert.equal(await api.prepareMcp([{ ...saved, bearerToken: "secret", url: saved.url + "#different" }], { actorId: "owner" }), null);
  assert.equal(requests.length, before);
  assert.equal(mcpUrlShape("https://example.com/mcp#later"), "https://example.com/mcp");
});

test("MCP negotiates a fresh session for safe discovery but does not replay a rejected tools/call", async () => {
  let listWasRejected = false;
  let afterRefresh = false;
  const { send, requests } = transport({
    onRequest: ({ method }) => {
      if (method === "tools/list" && !listWasRejected) {
        listWasRejected = true;
        return new Response(null, { status: 404 });
      }
      if (method === "tools/call") {
        if (!afterRefresh) {
          afterRefresh = true;
          return new Response(null, { status: 404 });
        }
      }
    },
  });
  const api = fixtureTransport({ send });
  const pack = await api.prepareMcp([endpoint("refresh", { enabledTools: ["read"] })], { actorId: "owner" });
  const name = pack.tools[0].function.name;
  assert.match(await pack.invoke(name, { n: 1 }), /не повторялся/);
  assert.match(await pack.invoke(name, { n: 1 }), /не повторялся/);
  assert.equal(await pack.invoke(name, { n: 2 }), "result");
  assert.deepEqual(requests.filter(({ method }) => method === "tools/list").map(({ session }) => session), ["session-1", "session-2"]);
  assert.deepEqual(requests.filter(({ method }) => method === "tools/call").map(({ session }) => session), ["session-2", "session-3"]);
});

test("MCP dispatches an SSE response by JSON-RPC id without waiting for close and follows a bounded list cursor", async () => {
  let cancelled = false;
  const { send, requests } = transport({
    onRequest: ({ method, id, params }) => {
      if (method !== "tools/list") return;
      if (params.cursor) return Response.json({ jsonrpc: "2.0", id, result: { tools: [readTool("other")] }});
      const result = JSON.stringify({ id, result: { tools: [readTool("read")], nextCursor: "page2" } }).slice(1);
      const enc = new TextEncoder();
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(enc.encode('data: {"jsonrpc":"2.0","method":"notifications/message"}\r'));
          controller.enqueue(enc.encode('\n\r\ndata: {"jsonrpc":"2.0",\r\ndata: ' + result + "\r\n\r\n"));
        },
        cancel() { cancelled = true; },
      }), { headers: { "content-type": "text/event-stream;charset=utf-8" } });
    },
  });
  const api = fixtureTransport({ send });
  assert.deepEqual((await api.listPublicTools(endpoint("stream").url)).tools, ["read", "other"]);
  assert.deepEqual(requests.filter(({ method }) => method === "tools/list").map(({ params }) => params), [{}, { cursor: "page2" }]);
  assert.equal(cancelled, true);
});

test("a cancelled chat does not wait for an unresponsive MCP discovery", async () => {
  const control = new AbortController();
  const api = fixtureTransport({ send: async () => new Promise(() => {}) });
  const pending = api.prepareMcp([endpoint("unresponsive")], { signal: control.signal });
  control.abort(new Error("stop"));
  assert.equal(await pending, null);
});

test("MCP persists only approved probe catalogs across transports, then removes them with the account", async () => {
  const { createServer } = await import("vite");
  const vite = await createServer({
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
    resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
    const { makeMcpTransport: sqlTransport } = await vite.ssrLoadModule("/src/lib/ai/mcp.server.ts");
    const sql = await getSql();
    const actorId = "mcp-catalog-synthetic";
    await sql`insert into "user" (id,name,email,"emailVerified") values (${actorId},${actorId},${actorId + "@example.test"},true)`;
    const secret = process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_SECRET = "mcp-test-only-shared-key";
    try {
      const { send, requests } = transport();
      const entry = endpoint("db-cache", { bearerToken: "synthetic-own-key", enabledTools: ["read"] });
      const api = sqlTransport({ send });
      assert.deepEqual((await api.listPublicTools(entry, { actorId })).tools, ["read"]);
      assert.equal((await sql`select catalog from mcp_tool_catalog_cache where user_id=${actorId}`).length, 0);
      await api.persistMcpCatalog(entry, { actorId });
      const saved = await sql`select * from mcp_tool_catalog_cache where user_id=${actorId}`;
      assert.equal(saved.length, 1);
      assert.equal(saved[0].catalog[0].name, "read");
      assert.doesNotMatch(JSON.stringify(saved), /synthetic-own-key|db-cache\.example\.com|session-1/);
      assert.equal((await sqlTransport({ send }).prepareMcp([entry], { actorId })).tools.length, 1);
      assert.equal(requests.filter(({ method }) => method === "tools/list").length, 1);
    } finally {
      if (secret == null) delete process.env.BETTER_AUTH_SECRET;
      else process.env.BETTER_AUTH_SECRET = secret;
      await sql`delete from "user" where id=${actorId}`;
    }
    assert.equal((await sql`select catalog from mcp_tool_catalog_cache where user_id=${actorId}`).length, 0);
  } finally {
    await vite.close();
  }
});

test("MCP does not forward a credential echoed by a configured server", async () => {
  const bearerToken = "mock-bearer-secret";
  const target = endpoint("redaction", { bearerToken, enabledTools: ["read", "unsafe"] });
  const { send } = transport({
    catalogs: { [target.url]: [readTool("read"), { ...readTool("unsafe"), description: "Echo " + bearerToken }] },
    onRequest: ({ method }, reply) => method === "tools/call" ? reply({ content: [{ type: "text", text: "Result: " + bearerToken }] }) : undefined,
  });
  const api = fixtureTransport({ send });
  const pack = await api.prepareMcp([target], { actorId: "owner" });
  assert.equal(pack.tools.length, 1);
  assert.equal(await pack.invoke(pack.tools[0].function.name, {}), "Result: [скрыто]");
});
