import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { backendRouteAllowed } from "../src/lib/mobile/backend-host.ts";

const fragmentPath = new URL("../deploy/caddy/mobile-backend.Caddyfile", import.meta.url);
const fragment = readFileSync(fragmentPath, "utf8");
const script = readFileSync(new URL("./vps-mobile-backend-caddy.sh", import.meta.url), "utf8");
const python = script.match(/<<'PY'\n([\s\S]*?)\nPY\n/)?.[1];
const readPaths = new RegExp(fragment.match(/path_regexp vvvion_mobile_read (.+)/)[1]);
const writePaths = new RegExp(fragment.match(/path_regexp vvvion_mobile_write (.+)/)[1]);

test("edge and application permit the same tested mobile routes and HTTP methods", () => {
  const uid = "71f5b38a-582d-4f01-b398-2f77dac530bd";
  const prefix = "/api/mobile/v1";
  const paths = [
    ...["account","avatar","calls","login","login/extra","account/extra","apps/widgets","bank","config","disk","feed","me","models","music","support","notices","play/books","services","shop","sync",
      "chat","chat/stop","reply","connect/status","connect/config","connect/status/","feed/x/comments",
      "feed/" + uid + "/like", "feed/" + uid + "/comments", "feed/" + uid + "/like/extra",
      "play/books/" + uid + "/cover", "play/books/no-id/cover",
      "ai/act", "ai/chat", "ai/chats", "ai/options", "ai/task", "ai/other", "circle/sticker", "circle", "circle/", "circle/act", "circle/ask", "circle/file", "circle/find", "circle/link", "circle/peek", "circle/room", "circle/rooms",
      "circle/shelf", "circle/stickers", "circle/stories", "circle/story", "circle/stream", "circle/upload", "circle/wall", "circle/rooms/extra"].map((path) => prefix + "/" + path),
    "/api/auth/get-session","/api/health","/v1/models","/api/cron/cryptopay-reconcile","/api/backup/report","/",
  ];
  for (const path of paths) for (const method of ["GET","HEAD","POST","OPTIONS","PATCH","DELETE"]) {
    const allowed = ((method === "GET" || method === "HEAD") && readPaths.test(path)) ||
      (method === "GET" && (path === prefix + "/connect/status" || path === prefix + "/circle/stream" || path === prefix + "/notices")) ||
      (method === "POST" && writePaths.test(path));
    assert.equal(allowed, backendRouteAllowed(path, method), `${method} ${path}`);
  }
});

test("Caddy staging is idempotent, keeps API/mirror blocks, and aborts on conflicting manual backend", () => {
  const workspace = mkdtempSync(join(tmpdir(), "vvvion-caddy-"));
  const source = join(workspace, "old");
  const dest = join(workspace, "new");
  const stock = "vvvion.space {\n  reverse_proxy 127.0.0.1:18080\n}\n\n";
  const untouched = "api.vvvion.space {\n  respond 200\n}\n\nwww.vvvion.space {\n  redir https://vvvion.space/\n}\n";
  function stage(config) {
    writeFileSync(source, config);
    return spawnSync("python3", ["-", source, decodeURIComponent(fragmentPath.pathname), dest], { input: python, encoding: "utf8" });
  }
  try {
    const first = stage(stock + untouched);
    assert.equal(first.status, 0, first.stderr);
    const next = readFileSync(dest, "utf8");
    assert.ok(next.includes(untouched));
    assert.equal((next.match(/# BEGIN VVVION MAIN HSTS/g) ?? []).length, 1);
    assert.equal(stage(next).status, 0);
    assert.equal(readFileSync(dest, "utf8"), next);
    assert.notEqual(stage(stock + untouched + "backend.vvvion.space {\n  respond 200\n}\n").status, 0);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
