/**
 * The whole move for real, on a throwaway CI machine: SSH, sudo, systemd, Docker, PostgreSQL, a build of the site.
 * It installs into /opt/vvvion and wipes it, so it refuses to run anywhere but GitHub Actions. See .github/workflows/backup-e2e.yml.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createServer as createVite } from "vite";

if (process.env.GITHUB_ACTIONS !== "true") throw new Error("Only for a disposable CI machine");
const root = fileURLToPath(new URL("..", import.meta.url));
const JOBS = "postgres://postgres:jobs-password-1@127.0.0.1:5543/jobs";
const SOURCE = "postgres://postgres:source-password-1@127.0.0.1:5544/site";
const COPY = "postgres://postgres:copy-password-1@127.0.0.1:5545/copy";
process.env.DATABASE_URL = JOBS;
process.env.BETTER_AUTH_SECRET = "e2e-auth-secret-e2e-auth-secret-1";
process.env.TELEGRAM_TOKEN_KEY = "tricky $HOME ${NOPE} 'quotes\" \\n value";
process.env.VVVION_SCHEDULER = "1";

/** `guard`: whether the check "this is the same machine" sees the real machine. */
async function load(guard) {
  /** Only two things differ from the real site: private addresses are allowed, and the machine may be this very one. */
  const patch = (code) => {
    const changes = [['import { lookupPublic } from "@/lib/security/net-guard";', "const lookupPublic = async (host) => [host];"], ...(guard ? [] : [['readFile("/proc/sys/kernel/random/boot_id", "utf8")', 'Promise.resolve("")']])];
    for (const [from, to] of changes) { assert.ok(code.includes(from), from); code = code.replace(from, to); }
    return code;
  };
  const vite = await createVite({
    root, configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { "@": `${root}/src` } },
    plugins: [{ name: "patch", enforce: "pre", transform: (code, id) => id.endsWith("/ssh.server.ts") ? patch(code) : null }],
  });
  return { ssh: await vite.ssrLoadModule("/src/lib/backup/ssh.server.ts"), jobs: await vite.ssrLoadModule("/src/lib/backup/jobs.server.ts"), plan: await vite.ssrLoadModule("/src/lib/backup/plan.ts"), copy: await vite.ssrLoadModule("/src/lib/backup/db-copy.ts"), http: await vite.ssrLoadModule("/src/lib/backup/http.server.ts"), close: () => vite.close() };
}
const sudo = (command) => execFileSync("sudo", ["sh", "-c", command], { encoding: "utf8" }).trim();
const say = (text) => console.log(`\n=== ${text}`);
async function one(url, text) {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try { return (await db.query(text)).rows; } finally { await db.end(); }
}
const lib = await load(false);

// ---------- the database by a link ----------
say("copy by link");
const noTls = lib.copy.parseDbLink(COPY);
await assert.rejects(lib.copy.lookAtDb(SOURCE, noTls), /не шифрует соединение/);
const link = lib.copy.parseDbLink(`${COPY}?sslmode=disable&host=/tmp&options=-c%20x`);
assert.doesNotMatch(link.url, /host=|options=/);
const look = await lib.copy.lookAtDb(SOURCE, link);
assert.equal(look.target.state, "empty");
assert.notEqual(look.source.version.split(".")[0], look.target.version.split(".")[0]);
const hooks = { step: () => undefined, canceled: () => false };
const copied = await lib.copy.copyDatabase(SOURCE, link, { replace: false, migrations: `${root}/migrations` }, hooks);
assert.ok(copied.rows > 1000);
assert.deepEqual(await one(COPY, 'select count(*)::int as n from "user"'), await one(SOURCE, 'select count(*)::int as n from "user"'));
await assert.rejects(lib.copy.copyDatabase(SOURCE, link, { replace: false, migrations: `${root}/migrations` }, hooks), /уже лежит копия/);
await lib.copy.copyDatabase(SOURCE, link, { replace: true, migrations: `${root}/migrations` }, hooks);
await assert.rejects(lib.copy.copyDatabase(SOURCE, lib.copy.parseDbLink(`${SOURCE}?sslmode=disable`), { replace: true }, hooks), /та же база/);
await assert.rejects(lib.copy.lookAtDb(SOURCE, lib.copy.parseDbLink(`${COPY.replace("copy-password-1", "wrong")}?sslmode=disable`)), /Логин или пароль/);
await assert.rejects(lib.copy.lookAtDb(SOURCE, lib.copy.parseDbLink(`${COPY.replace("5545", "5999")}?sslmode=disable`)), /не отвечает/);

// ---------- the same by pg_dump and psql ----------
say("copy by the tools of PostgreSQL");
await one(SOURCE, "create database tools");
const beside = SOURCE.replace(/\/site$/, "/tools"), byTools = lib.copy.parseDbLink(`${beside}?sslmode=disable`);
const quick = await lib.copy.copyByTools(`${SOURCE}?sslmode=disable`, byTools, { replace: false }, hooks);
assert.equal(quick.way, "tools");
assert.ok(quick.rows > 40_000);
await assert.rejects(lib.copy.copyByTools(`${SOURCE}?sslmode=disable`, byTools, { replace: false }, hooks), /уже лежит копия/);
await lib.copy.copyByTools(`${SOURCE}?sslmode=disable`, byTools, { replace: true }, hooks);
await assert.rejects(lib.copy.copyByTools(`${SOURCE}?sslmode=disable`, byTools, { replace: true }, { ...hooks, canceled: () => true }), /отменено/);
assert.deepEqual(await one(beside, "select count(*)::int as n from room_messages"), await one(SOURCE, "select count(*)::int as n from room_messages"));
assert.equal((await lib.copy.copyBest(`${SOURCE}?sslmode=disable`, byTools, { replace: true }, hooks)).way, "tools");

// ---------- the move ----------
const site = createServer((req, res) => {
  const parts = [];
  req.on("data", (part) => parts.push(part)).on("end", async () => {
    try {
      const answer = await lib.http.handleBackupReport(new Request(`http://site${req.url}`, { method: req.method, headers: req.headers, body: Buffer.concat(parts), duplex: "half" }));
      res.writeHead(answer.status, { "content-type": "application/json" }).end(await answer.text());
    } catch (error) { console.error(error); res.writeHead(500).end(); }
  });
});
await new Promise((resolve) => site.listen(4310, "127.0.0.1", resolve));
const target = { host: "127.0.0.1", port: 22, username: "mover", secret: readFileSync(process.env.E2E_KEY, "utf8"), appPort: 3000 };

const real = await load(true);
target.hostKey = await lib.ssh.peekBackupKey(target);
await assert.rejects(real.ssh.probeServer(target, 1, false), /на котором сейчас работает сайт/);
await assert.rejects(real.ssh.wipeServer(target), /на котором сейчас работает сайт/);
await real.close();
await assert.rejects(lib.ssh.wipeServer(target), /Удалять нечего/);
await assert.rejects(lib.ssh.probeServer({ ...target, hostKey: "SHA256:wrong" }, 1, false), /Отпечаток/);

async function move(password, source, tunnel) {
  const options = { code: true, database: true, settings: true, mega: true };
  const job = await lib.jobs.withDb((db) => lib.jobs.createJob(db, { userId: "admin", hostMasked: "x", sshPort: 22, sshUser: "mover", appPort: 3000, publicUrl: "https://copy.example", options }));
  assert.ok(job.token, JSON.stringify(job));
  const env = lib.plan.buildEnv({ publicUrl: "https://copy.example", appPort: 3000, postgresPassword: password, include: ["BETTER_AUTH_SECRET", "TELEGRAM_TOKEN_KEY", "VVVION_SCHEDULER"], source: process.env, sourceDatabaseUrl: source });
  await lib.ssh.launchAgent(target, { job: { id: job.id, token: job.token, site: "http://127.0.0.1:4310", commit: process.env.GITHUB_SHA, branch: "main", appPort: 3000, options, mirrors: lib.plan.DEFAULT_MIRRORS }, envText: Object.entries(env).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join("\n") }, tunnel, async () => true);
  return job.id;
}
async function until(id, statuses, minutes) {
  const end = Date.now() + minutes * 60_000;
  let seen = "";
  for (;;) {
    const view = await lib.jobs.withDb((db) => lib.jobs.jobView(db, id));
    const line = view.steps.map((step) => `${step.key}:${step.status}`).join(" ");
    if (line !== seen) console.log(new Date().toISOString().slice(11, 19), view.status, `${view.percent}%`, line);
    seen = line;
    if (statuses.includes(view.status)) return view;
    if (["failed", "done", "canceled"].includes(view.status) || Date.now() > end) {
      console.log(view.error, view.logs, sudo("tail -50 /opt/vvvion/.migrate/agent.log; journalctl -u vvvion-migrate -n 30 --no-pager"));
      throw new Error(`stopped as ${view.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
/** Straight into the new database, as its owner. */
const inside = (sql) => sudo(`cd /opt/vvvion/src && docker compose exec -T db psql -U vvvion -d vvvion -tAc "${sql.replaceAll('"', '\\"')}"`);

say("probe");
const probe = await lib.ssh.probeServer(target, 1024 ** 3, false, { host: "127.0.0.1", port: 5544 });
console.log(probe.checks.map((check) => `${check.level} ${check.text}`).join("\n"));
assert.equal(probe.canStart, true);
assert.equal(probe.checks.find((check) => check.key === "reach-db").level, "ok");

say("first move: the source does not open from there, and at first not through the site either");
const hidden = SOURCE.replace("127.0.0.1:5544", "hidden-database.invalid:5432");
execFileSync("docker", ["stop", "-t", "2", "e2e-source"]);
const first = await move("firstPassword123", hidden, { host: "127.0.0.1", port: 5544 });
const failed = await until(first, ["failed"], 30);
assert.match(failed.error, /Исходная база не отвечает/);
execFileSync("docker", ["start", "e2e-source"]);
await new Promise((resolve) => setTimeout(resolve, 5000));
say("retry from the panel");
assert.equal((await lib.jobs.withDb((db) => lib.jobs.queueCommand(db, first, "retry:database"))).ok, true);
const done = await until(first, ["done"], 20);
assert.equal(done.result.counts.every((row) => row.level === "ok"), true);
const health = await (await fetch("http://127.0.0.1:3000/api/health")).json();
assert.deepEqual([health.ok, health.db, health.commit], [true, true, process.env.GITHUB_SHA]);
const [{ n: people }] = await one(SOURCE, 'select count(*)::int as n from "user"');
assert.equal(Number(inside('select count(*) from "user"')), people);
assert.equal(inside("select md5(string_agg(name, ',' order by id)) from \"user\""), (await one(SOURCE, "select md5(string_agg(name, ',' order by id)) as h from \"user\""))[0].h);
const running = JSON.parse(sudo("docker inspect $(cd /opt/vvvion/src && docker compose ps -q app)"))[0].Config.Env;
assert.ok(running.includes(`TELEGRAM_TOKEN_KEY=${process.env.TELEGRAM_TOKEN_KEY}`), "a setting must arrive unchanged");
assert.ok(running.includes("BETTER_AUTH_SECRET=e2e-auth-secret-e2e-auth-secret-1") && running.includes("BETTER_AUTH_URL=https://copy.example"));
assert.equal(running.some((item) => item.startsWith("VVVION_SCHEDULER")), false);

say("nothing secret is left behind");
assert.equal(sudo("ls -A /opt/vvvion/backup"), "");
assert.equal(sudo("test ! -e /opt/vvvion/.migrate/.env && echo gone"), "gone");
// The brackets keep the search itself, which sudo writes into its log, from being found.
assert.equal(sudo("grep -rlE 'source-password[-]1|firstPassword[1]23|e2e-auth[-]secret' /opt/vvvion/.migrate /tmp /var/log 2>/dev/null || true"), "");
assert.equal(sudo("stat -c %a /opt/vvvion/src/.env /opt/vvvion/src/docker-compose.override.yml /opt/vvvion/.migrate | sort -u | tr '\\n' ' '"), "600 700");
assert.equal(sudo("systemctl is-enabled vvvion-migrate || true"), "disabled");
const words = JSON.stringify(await one(JOBS, "select options, result, error from backup_jobs")) + JSON.stringify(await one(JOBS, "select text from backup_log"));
assert.doesNotMatch(words, /source-password-1|firstPassword123|e2e-auth-secret|PRIVATE KEY/);

say("schedule");
assert.equal(await lib.ssh.checkSchedule(target), "disabled");
assert.equal(await lib.ssh.setSchedule(target, true, "cron-secret-value"), "enabled");
assert.equal(await lib.ssh.setSchedule(target, false, ""), "disabled");

say("second move over the first: the earlier database is kept");
await one(SOURCE, `insert into "user"(id, name, email, "emailVerified") values ('late', 'Поздний гость', 'late@x.io', true)`);
const again = await lib.ssh.probeServer(target, 1024 ** 3, true, null);
assert.equal(again.canStart, true, JSON.stringify(again.checks));
assert.equal((await lib.ssh.probeServer(target, 1024 ** 3, false, null)).canStart, false);
await until(await move("secondPassword456", SOURCE, null), ["done"], 25);
assert.equal(inside("select name from \"user\" where id = 'late'"), "Поздний гость");
const kept = inside("select datname from pg_database where datname like 'vvvion_before_%'");
assert.match(kept, /^vvvion_before_\d+$/);
assert.equal((await (await fetch("http://127.0.0.1:3000/api/health")).json()).db, true);

say("cancel in the middle of a build");
const third = await move("thirdPassword789", SOURCE, null);
await until(third, ["running"], 1);
await lib.jobs.withDb((db) => lib.jobs.queueCommand(db, third, "cancel"));
for (let i = 0; spawnSync("systemctl", ["is-active", "--quiet", "vvvion-migrate"]).status === 0; i += 1) { assert.ok(i < 60, "the mover did not stop"); await new Promise((resolve) => setTimeout(resolve, 2000)); }
assert.equal(sudo("test ! -e /opt/vvvion/.migrate/.env && echo gone"), "gone");

say("wipe");
await lib.ssh.wipeServer(target);
assert.equal(sudo("ls -d /opt/vvvion /var/lib/vvvion-mirror 2>/dev/null || true"), "");
assert.equal(sudo("docker volume ls -q | grep vvvion || true"), "");
site.close();
await lib.close();
say("all good");
process.exit(0);
