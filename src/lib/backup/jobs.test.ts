import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applyReport, createJob, hashToken, newToken, queueCommand, rateLimited, sameToken } from "./jobs.server.ts";

const migration = readFileSync(new URL("../../../migrations/0060_backup.sql", import.meta.url), "utf8");

async function db() {
  const pg = new PGlite();
  await pg.exec(migration);
  return {
    query: async <T>(text: string, params?: unknown[]) => {
      const result = await pg.query<T>(text, params);
      return result.rows;
    },
  };
}

test("only one transfer can run", async () => {
  const sql = await db();
  const first = await createJob(sql, job());
  assert.equal("token" in first, true);
  const second = await createJob(sql, job());
  assert.deepEqual(second, { error: "active" });
});

test("a bad, expired or finished token is the same refusal", async () => {
  const sql = await db();
  const created = await createJob(sql, job());
  if (!("token" in created)) throw new Error("job");
  const ok = await applyReport(sql, created.token, { jobId: created.id, seq: 1, steps: [{ key: "preflight", status: "running", percent: 10, detail: "ok" }] });
  assert.equal(ok.ok, true);
  assert.deepEqual(await applyReport(sql, "nope", { jobId: created.id, seq: 2 }), { ok: false });
  assert.deepEqual(await applyReport(sql, "", { jobId: created.id, seq: 2 }), { ok: false });
  await sql.query("update backup_jobs set token_expires_at = now() - interval '1 hour' where id = $1", [created.id]);
  assert.deepEqual(await applyReport(sql, created.token, { jobId: created.id, seq: 2 }), { ok: false });
  await sql.query("update backup_jobs set token_expires_at = now() + interval '1 hour', status = 'done' where id = $1", [created.id]);
  assert.deepEqual(await applyReport(sql, created.token, { jobId: created.id, seq: 2 }), { ok: false });
  assert.equal(sameToken(hashToken(newToken()), ""), false);
});

test("the same seq does not rewind the percent and secrets are scrubbed", async () => {
  const sql = await db();
  const created = await createJob(sql, job());
  if (!("token" in created)) throw new Error("job");
  process.env.BACKUP_TEST_SECRET = "super-secret-value";
  await applyReport(sql, created.token, { jobId: created.id, seq: 1, steps: [{ key: "preflight", status: "done", percent: 100, detail: "super-secret-value" }], logs: [{ text: "see super-secret-value", level: "info", step: "preflight" }] });
  const again = await applyReport(sql, created.token, { jobId: created.id, seq: 1, steps: [{ key: "preflight", status: "running", percent: 1 }] });
  assert.equal(again.ok, true);
  const rows = await sql.query<{ percent: string; text: string }>("select j.percent::text, l.text from backup_jobs j join backup_log l on l.job_id = j.id where j.id = $1", [created.id]);
  assert.equal(Number(rows[0]?.percent) > 0, true);
  assert.equal(rows.some((row) => row.text.includes("super-secret-value")), false);
  delete process.env.BACKUP_TEST_SECRET;
  const command = await queueCommand(sql, created.id, "pause");
  assert.equal(command.ok, true);
});

test("a failed move hears retry and cancel, and a late report does not undo the button", async () => {
  const sql = await db();
  const created = await createJob(sql, job());
  if (!("token" in created)) throw new Error("job");
  const send = (seq: number, status: string, detail = "") => applyReport(sql, created.token, { jobId: created.id, seq, steps: [{ key: "code", status, percent: 10, detail }] });
  const now = async () => (await sql.query<{ status: string; error: string }>("select status, error from backup_jobs where id = $1", [created.id]))[0];
  await send(1, "failed", "Код не скачался");
  assert.deepEqual(await now(), { status: "failed", error: "Код не скачался" });
  assert.equal((await send(2, "failed", "Код не скачался")).ok, true);
  assert.equal((await now())?.status, "failed");
  assert.equal((await queueCommand(sql, created.id, "retry:code")).ok, true);
  const heard = await send(3, "failed", "Код не скачался");
  assert.deepEqual(heard.ok && heard.commands, ["retry:code"]);
  assert.equal((await now())?.status, "running");
  await send(4, "done");
  assert.equal((await now())?.status, "running");
  assert.equal((await queueCommand(sql, created.id, "skip:database")).ok, false);
  await queueCommand(sql, created.id, "cancel");
  const last = await send(5, "running");
  assert.deepEqual(last.ok && last.commands, ["cancel"]);
  assert.equal((await now())?.status, "canceled");
});

test("a database copy has steps of its own and dies with the process that made it", async () => {
  const sql = await db();
  const created = await createJob(sql, { ...job(), options: { kind: "db" } });
  if (!("token" in created)) throw new Error("job");
  const steps = await sql.query<{ key: string }>("select key from backup_steps where job_id = $1 order by position", [created.id]);
  assert.deepEqual(steps.map((step) => step.key), ["db-check", "db-schema", "db-data", "db-verify"]);
  assert.equal((await queueCommand(sql, created.id, "pause")).ok, false);
  assert.deepEqual(await createJob(sql, job()), { error: "active" });
  await sql.query("update backup_jobs set heartbeat_at = now() - interval '10 minutes'");
  assert.equal("token" in await createJob(sql, job()), true);
});

test("the body rate limit trips", () => {
  for (let i = 0; i < 20; i += 1) rateLimited("burst");
  assert.equal(rateLimited("burst"), true);
});

function job() {
  return { userId: "admin", hostMasked: "203.0.113.x", sshPort: 22, sshUser: "root", appPort: 3000, publicUrl: "https://copy.example", options: { code: true, database: true, settings: true, mega: true } };
}
