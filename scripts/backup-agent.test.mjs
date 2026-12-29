import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stat } from "node:fs/promises";
import test from "node:test";
import {
  applyCommand, blankState, blobPath, compareCounts, composeFiles, copyBlob, countsSql, enabledSteps, executeStep, megaKey, nextStep, openSeal,
  caddyWords, parseEnv, pgTool, postgresMajor, restoreList, scrub, sourceEnv, takeReady,
} from "./backup-agent.mjs";

const context = (extra = {}) => {
  const job = { id: "j1", commit: "a".repeat(40), branch: "main", appPort: 3000, options: { mega: true }, mirrors: {} };
  const logs = [];
  return { job, env: {}, secrets: ["node-token-secret"], state: blankState(job), facts: { mem: 8 * 1024 ** 3, swap: 0 }, logs, note: (level, text) => logs.push(text), warn: (text) => logs.push(text),
    sh: async () => ({ code: 0, out: "", err: "" }), write: async () => undefined, drop: async () => undefined, sleep: async () => undefined, kill: () => undefined, free: async () => 0, size: (path) => stat(path).then((info) => info.size, () => 0), ...extra };
};

test("blob path matches the site hash", () => {
  const source = readFileSync(new URL("../src/lib/social/mega.ts", import.meta.url), "utf8");
  assert.match(source, /createHash\("sha256"\)\.update\(userId\)\.digest\("hex"\)\.slice\(0, 32\)/);
  assert.equal(blobPath("node", "user-42", "file"), `node/${megaKey("user-42")}/file`);
});

test("a sealed node key opens with the secret of the site and only with it", () => {
  const key = createHash("sha256").update("auth-secret").digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update("token-value", "utf8"), cipher.final()]);
  const sealed = Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  assert.equal(openSeal(sealed, "auth-secret"), "token-value");
  assert.throws(() => openSeal(sealed, "other-secret"));
});

test("the password of the source is never an argument, and its port and TLS are respected", () => {
  const env = sourceEnv("postgresql://site:p%40ss-word@db.example:6543/vv?sslmode=require");
  assert.deepEqual([env.PGHOST, env.PGPORT, env.PGUSER, env.PGPASSWORD, env.PGDATABASE, env.PGSSLMODE], ["db.example", "6543", "site", "p@ss-word", "vv", "verify-full"]);
  const args = pgTool("postgres:16-alpine", env, ["pg_dump"], true);
  assert.equal(args.some((item) => item.includes("p@ss-word") || item.includes("p%40ss")), false);
  assert.ok(args.includes("PGPASSWORD") && args.includes("/etc/ssl/certs/ca-certificates.crt:/ca.crt:ro"));
  assert.equal(sourceEnv("postgres://u:p@h/d?sslmode=no-verify").PGSSLMODE, "require");
  assert.equal(sourceEnv("postgres://u:p@h/d").PGSSLMODE, "prefer");
  const channel = sourceEnv("postgres://u:p@h:5433/d?sslmode=require", 40123);
  assert.deepEqual([channel.PGHOST, channel.PGPORT, channel.PGSSLMODE], ["127.0.0.1", "40123", "require"]);
  assert.equal(sourceEnv("not a link"), null);
});

test("every setting reaches the container as it is", () => {
  const key = '{"private_key":"-----BEGIN-----\\nabc$HOME${X}\\n"}';
  const files = composeFiles(parseEnv(`FIREBASE_SERVICE_ACCOUNT_JSON=${JSON.stringify(key)}\nTELEGRAM_TOKEN_KEY="t"\nPOSTGRES_PASSWORD="pw"\nAPP_PORT="3000"\nBACKUP_SOURCE_DATABASE_URL="postgres://secret"\n`), { commit: "c".repeat(40), vars: { POSTGRES_MAJOR: "17" } });
  const { services } = JSON.parse(files.override);
  // Compose reads "$$" as one "$".
  assert.equal(services.app.environment.FIREBASE_SERVICE_ACCOUNT_JSON.replaceAll("$$", "$"), key);
  assert.equal(services.app.environment.TELEGRAM_TOKEN_KEY, "t");
  assert.equal(services.app.build.args.VVVION_BUILD_SHA, "c".repeat(40));
  assert.deepEqual(files.env.trim().split("\n"), ["POSTGRES_PASSWORD=pw", "APP_PORT=3000", "POSTGRES_MAJOR=17"]);
  assert.doesNotMatch(files.override + files.env, /postgres:\/\/secret/);
});

test("lost rows, an emptied or a missing table stop the move; a few new rows do not", () => {
  assert.equal(compareCounts({ user: 1000, posts: 5 }, { user: 1003, posts: 5 }).failed, false);
  assert.equal(compareCounts({ user: 1000 }, { user: 900 }).failed, true);
  assert.equal(compareCounts({ user: 25 }, { user: 0 }).failed, true);
  assert.equal(compareCounts({ user: 0 }, {}).failed, true);
  assert.equal(compareCounts({}, {}).failed, true);
  assert.match(countsSql(['we"ird']), /public\."we""ird"/);
  assert.equal(postgresMajor("170002"), "17");
  assert.equal(postgresMajor(""), "");
});

test("extensions of a managed database are left out of the restore", () => {
  const list = "; header\n2; 3079 16385 EXTENSION - pg_stat_statements \n4000; 0 0 COMMENT - EXTENSION pg_stat_statements \n3; 3079 1 EXTENSION - pg_trgm \n215; 1259 16400 TABLE public user site\n";
  const result = restoreList(list, ["pg_trgm", "plpgsql"]);
  assert.deepEqual(result.dropped, ["pg_stat_statements"]);
  assert.match(result.text, /pg_trgm/);
  assert.match(result.text, /TABLE public user/);
  assert.doesNotMatch(result.text, /pg_stat/);
});

test("a failed step waits for a retry, a cancel ends everything, finished work is not repeated", async () => {
  const ctx = context({ sh: async (cmd) => ({ code: cmd === "git" ? 1 : 0, out: "", err: "fatal: node-token-secret refused" }) });
  for (const key of ["preflight", "system"]) ctx.state.steps[key].status = "done";
  assert.deepEqual(nextStep(ctx.state, ctx.job.options), { key: "code" });
  const step = await executeStep("code", ctx);
  assert.equal(step.status, "failed");
  assert.match(step.detail, /Код не скачался: fatal: \*\*\* refused/);
  assert.deepEqual(nextStep(ctx.state, ctx.job.options), { wait: true });
  applyCommand(ctx, "retry:code");
  assert.deepEqual(nextStep(ctx.state, ctx.job.options), { key: "code" });
  applyCommand(ctx, "pause");
  assert.deepEqual(nextStep(ctx.state, ctx.job.options), { wait: true });
  applyCommand(ctx, "continue");
  applyCommand(ctx, "skip:database");
  assert.equal(ctx.state.steps.database.status, "pending");
  applyCommand(ctx, "skip:mega");
  assert.equal(ctx.state.steps.mega.status, "skipped");
  applyCommand(ctx, "cancel");
  assert.deepEqual(nextStep(ctx.state, ctx.job.options), { over: "canceled" });
  assert.deepEqual(enabledSteps({ mega: false, database: false, settings: false }), ["preflight", "system", "code", "config", "build", "start", "verify"]);
});

test("a wrong commit is refused", async () => {
  const ctx = context({ sh: async (cmd, args) => ({ code: 0, out: args?.includes("rev-parse") ? "b".repeat(40) : "", err: "" }) });
  assert.equal((await executeStep("code", ctx)).status, "failed");
});

test("a file goes on from where it stopped and is renamed only when whole", async () => {
  const body = randomBytes(300_000);
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.headers["x-start"]);
    const from = Number(req.headers["x-start"]);
    if (req.headers.authorization !== "Bearer node-token-secret") { res.writeHead(401).end(); return; }
    // The first answer breaks in the middle.
    if (seen.length === 1) { res.writeHead(200, { "content-length": body.length - from }); res.write(body.subarray(from, from + 100_000), () => setTimeout(() => res.destroy(), 30)); return; }
    res.end(body.subarray(from));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const root = mkdtempSync(join(tmpdir(), "vv-mirror-"));
  const node = { id: "n1", host: "127.0.0.1", port: server.address().port, tls: "none", token: "node-token-secret" };
  const file = { userId: "u", id: "f", bytes: body.length };
  mkdirSync(join(root, "n1", megaKey("u")), { recursive: true });
  writeFileSync(join(root, `${blobPath("n1", "u", "f")}.part`), body.subarray(0, 50_000));
  await copyBlob(context(), node, file, root);
  assert.equal(seen[0], "50000");
  assert.ok(seen.length >= 2 && Number(seen[1]) > 50_000);
  assert.ok(readFileSync(join(root, blobPath("n1", "u", "f"))).equals(body));
  const asked = seen.length;
  await copyBlob(context(), node, file, root);
  assert.equal(seen.length, asked);
  await assert.rejects(copyBlob(context(), { ...node, token: "wrong" }, { ...file, id: "g" }, root), /401/);
  server.close();
});

test("secrets do not get into what the site is told", () => {
  assert.equal(scrub("token github-token-value Bearer github-token-value postgres://u:pass-word@h/d", ["github-token-value"]).match(/github-token-value|pass-word/), null);
});

test("a ready image is taken only when it is of the same commit and runs on this processor", async () => {
  const commit = "c".repeat(40);
  const answers = (label, runs) => async (_cmd, args) => ({ code: args[0] === "run" && !runs ? 1 : 0, out: args[0] === "image" ? `${label}\n` : "", err: "" });
  const make = (sh) => { const ctx = context({ sh, write: async () => undefined }); ctx.state.commit = commit; return ctx; };
  const good = make(answers(commit, true));
  assert.equal(await takeReady(good), true);
  assert.equal(good.state.image, `ghcr.io/yarixxcod/vvvion-web:sha-${commit}`);
  assert.equal(await takeReady(make(answers("d".repeat(40), true))), false);
  assert.equal(await takeReady(make(answers(commit, false))), false);
  assert.equal(await takeReady(make(async () => ({ code: 1, out: "", err: "" }))), false);
});

test("Caddy gets the address of the site, and only an https one", () => {
  const words = caddyWords("https://vvvion.space", 3000, "backend.vvvion.space {\n\treverse_proxy 127.0.0.1:18080\n}");
  assert.match(words, /^vvvion\.space \{/);
  assert.match(words, /backend\.vvvion\.space \{\n\treverse_proxy 127\.0\.0\.1:3000/);
  assert.doesNotMatch(caddyWords("https://copy.example", 3000, "backend"), /backend/);
  assert.equal(caddyWords("http://1.2.3.4", 3000), "");
});
