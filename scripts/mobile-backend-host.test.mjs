import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { H3 } from "h3-v2";
import { serve } from "srvx";
import middleware from "../server/middleware/00-00-mobile-backend.ts";
import { backendRouteAllowed, MOBILE_READ_PATHS, MOBILE_WRITE_PATHS, secureBackendTransport } from "../src/lib/mobile/backend-host.ts";

const backend = "https://backend.vvvion.space";
const uuid = "e9a8316c-57a9-4862-94b2-c79c5cc71683";
const upstream = (remoteAddress, url, headers = {}, encrypted = false) => {
  const req = new Request(url, { headers });
  Object.defineProperty(req, "runtime", { value: { node: { req: { socket: { remoteAddress, encrypted } } } } });
  return req;
};

function route(method, path, origin = backend, headers = {}) {
  const req = new Request(origin + path, { method, headers });
  const headersOut = new Headers();
  return middleware({ url: new URL(req.url), req, res: { headers: headersOut } }, () =>
    new Response("downstream", { status: 202, headers: headersOut }));
}

test("all and only the existing native API route methods are enumerated", () => {
  const root = "src/routes/api/mobile/v1";
  const files = readdirSync(root, { recursive: true }).filter((p) => p.endsWith(".ts"));
  assert.equal(files.length, 64);
  for (const file of files) {
    const source = readFileSync(`${root}/${file}`, "utf8");
    const path = source.match(/createFileRoute\("([^"]+)"\)/)?.[1].replaceAll("$id", uuid);
    assert.ok(path, file);
    const handlers = source.match(/handlers:\s*\{([\s\S]*)/)[1];
    for (const method of ["GET", "HEAD", "POST", "OPTIONS", "DELETE", "PUT", "PATCH"]) {
      const declared = new RegExp(`\\b${method}:`).test(handlers);
      assert.equal(backendRouteAllowed(path, method), declared, `${file}: ${method}`);
    }
  }
});

test("Caddy in front of the backend lets through exactly the same addresses", () => {
  const caddy = readFileSync("deploy/caddy/mobile-backend.Caddyfile", "utf8");
  const rule = (name) => new RegExp(caddy.match(new RegExp(`path_regexp ${name} (\\S+)`))[1]);
  const read = rule("vvvion_mobile_read"), write = rule("vvvion_mobile_write");
  const get = caddy.match(/@connectStatus \{\s+method GET\s+path ([^\n]+)/)[1].split(" ");
  const all = [...MOBILE_READ_PATHS, ...MOBILE_WRITE_PATHS, `/play/books/${uuid}/cover`, `/feed/${uuid}/like`, `/feed/${uuid}/comments`, "/connect/status", "/circle/stream", "/notices", "/unknown", "/petty"];
  for (const path of all) {
    const full = "/api/mobile/v1" + path;
    assert.equal(read.test(full) || get.includes(full), backendRouteAllowed(full, "GET"), `GET ${path}`);
    assert.equal(write.test(full), backendRouteAllowed(full, "POST"), `POST ${path}`);
  }
});

test("backend ingress is mobile-only and legacy hosts remain unchanged", async () => {
  const config = route("GET", "/api/mobile/v1/config");
  assert.equal(config.status, 202);
  assert.equal(config.headers.get("x-vvvion-mobile-host"), "backend.vvvion.space");
  assert.equal(route("GET", "/api/mobile/v1/config", "https://vvvion.space").headers.has("x-vvvion-mobile-host"), false);
  assert.equal(route("POST", `/api/mobile/v1/feed/${uuid}/comments`).status, 202);
  assert.equal(route("GET", "/api/mobile/v1/connect/status").status, 202);
  assert.equal(route("POST", "/api/mobile/v1/connect/config").status, 202);
  for (const path of ["/", "/api/chat", "/api/auth/get-session", "/api/cron/task", "/v1/models",
    "/_serverFn/fake", "/api/mirror/ready", "/api/security/csp-report", "/api/mobile/v1/", "/api/mobile/v1/feed/future", "/api/mobile/v1/config/",
    "/api/mobile/v1/confi%67"]) {
    const reply = route("GET", path);
    assert.equal(reply.status, 404, path);
    assert.equal(reply.headers.has("access-control-allow-origin"), false);
  }
  assert.equal(route("OPTIONS", "/api/mobile/v1/chat").status, 404);
  assert.equal(await route("HEAD", "/api/auth/get-session").text(), "");
  assert.equal(route("GET", "/api/chat", "https://vvvion.space").status, 202);
  assert.equal(route("GET", "/api/chat", "https://rus.vvvion.space").status, 202);
  assert.equal(route("GET", "/v1/models", "https://api.vvvion.space").status, 202);
});

test("backend transport trusts its socket and consistent headers, not spoofable forwarding alone", () => {
  const plain = "http://backend.vvvion.space/api/mobile/v1/me";
  const tls = "https://backend.vvvion.space/api/mobile/v1/me";
  const headers = { host: "backend.vvvion.space", "x-forwarded-host": "backend.vvvion.space", "x-forwarded-proto": "https" };
  assert.equal(secureBackendTransport(upstream("127.0.0.1", plain, headers)), true);
  assert.equal(secureBackendTransport(upstream("::ffff:127.0.0.1", tls, headers)), true);
  assert.equal(secureBackendTransport(upstream("203.0.113.10", plain, { ...headers, "x-forwarded-for": "127.0.0.1" })), false);
  assert.equal(secureBackendTransport(upstream("203.0.113.10", tls, headers)), false);
  assert.equal(secureBackendTransport(upstream("203.0.113.10", tls, { host: "backend.vvvion.space" }, true)), true);
  assert.equal(secureBackendTransport(upstream("127.0.0.1", plain, { ...headers, host: "vvvion.space" })), false);
  assert.equal(secureBackendTransport(upstream("127.0.0.1", plain, { ...headers, "x-forwarded-host": "api.vvvion.space" })), false);
  assert.equal(secureBackendTransport(upstream("127.0.0.1", plain, { ...headers, "x-vvvion-mirror-host": "rus.vvvion.space" })), false);
});

test("H3 and Srvx preserve alias marker from the real loopback proxy hop", async () => {
  const app = new H3();
  app.use(middleware);
  app.get("/api/mobile/v1/config", () => Response.json({ fixture: true }));
  app.get("/api/health", () => Response.json({ site: true }));
  const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch, silent: true });
  try {
    await server.ready();
    const port = new URL(server.url).port;
    const hit = (path, headers) => new Promise((resolve, reject) => {
      httpRequest({ hostname: "127.0.0.1", port, path, headers }, response => {
        response.resume();
        response.once("end", () => resolve(response));
      }).once("error", reject).end();
    });
    const headers = { Host: "backend.vvvion.space", "X-Forwarded-Host": "backend.vvvion.space", "X-Forwarded-Proto": "https" };
    const result = await hit("/api/mobile/v1/config", headers);
    assert.equal(result.statusCode, 200);
    assert.equal(result.headers["x-vvvion-mobile-host"], "backend.vvvion.space");
    assert.equal((await hit("/api/health", headers)).statusCode, 404);
    assert.equal((await hit("/api/mobile/v1/config", { Host: "backend.vvvion.space" })).statusCode, 403);
    assert.equal((await hit("/api/health", { Host: "vvvion.space" })).statusCode, 200);
  } finally {
    await server.close();
  }
});
