import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildEnv,
  envNameAllowed,
  evaluateProbe,
  fixNeonUrl,
  maskHost,
  percentOf,
  plannedSteps,
  publicUrlOk,
  scrub,
  scheduleTimerState,
  summarizeSchedule,
  stepTransition,
  jobTransition,
} from "./plan.ts";

test("weights stay on 100 and drop disabled stages", () => {
  const all = plannedSteps({ mega: true });
  const total = all.reduce((sum, step) => sum + step.weight, 0);
  assert.equal(total, 100);
  const slim = plannedSteps({ mega: false, database: false });
  assert.equal(slim.some((step) => step.key === "mega" || step.key === "database"), false);
  assert.equal(percentOf(slim.map((step) => ({ ...step, status: "done", percent: 100 }))), 100);
});

test("percent does not move backwards", () => {
  const steps = plannedSteps({ mega: false }).map((step) => ({ ...step, percent: 0 }));
  steps[0] = { ...steps[0], status: "done", percent: 100 };
  const first = percentOf(steps, 0);
  steps[0] = { ...steps[0], status: "running", percent: 10 };
  assert.equal(percentOf(steps, first), first);
});

test("status transitions stay final", () => {
  assert.equal(jobTransition("running", "paused"), "paused");
  assert.equal(jobTransition("done", "running"), "done");
  assert.equal(jobTransition("failed", "running"), "failed");
  assert.equal(stepTransition("failed", "running"), "running");
  assert.equal(stepTransition("done", "failed"), "done");
  // A quick step can be reported finished without ever being seen running.
  assert.equal(stepTransition("pending", "done"), "done");
  assert.equal(stepTransition("pending", "failed"), "failed");
});

test("scrub hides secrets, urls and bearer headers", () => {
  const text = scrub("pass sword-secret-value and https://u:swordfish-pass@db.example/x Authorization: Bearer abcdefghijklmnop", ["sword-secret-value", "abcdefghijklmnop", "swordfish-pass"]);
  assert.equal(text.includes("sword-secret-value"), false);
  assert.equal(text.includes("swordfish-pass"), false);
  assert.equal(text.includes("abcdefghijklmnop"), false);
  assert.match(text, /Bearer \*\*\*/);
});

test("neon url drops the pooler and requires ssl", () => {
  const next = fixNeonUrl("postgres://u:p@ep-name-pooler.region.aws.neon.tech/vv?sslmode=require");
  assert.equal(next.includes("-pooler"), false);
  // Any other server keeps its own rules: it may have no TLS or a certificate of its own.
  assert.equal(fixNeonUrl("postgres://u:p@my-pooler.example:6432/vv"), "postgres://u:p@my-pooler.example:6432/vv");
  assert.match(fixNeonUrl("postgres://u:p@ep-name.region.aws.neon.tech/vv"), /sslmode=require/);
});

test("allowlist refuses the database url and build env omits it", () => {
  assert.equal(envNameAllowed("DATABASE_URL"), false);
  assert.equal(envNameAllowed("VITE_AUTH_ENABLED"), false);
  assert.equal(envNameAllowed("GROK_AUTH_SECRET"), false);
  assert.equal(envNameAllowed("TOPUP_MIN_RUB"), true);
  const env = buildEnv({
    publicUrl: "https://copy.example",
    appPort: 3000,
    postgresPassword: "generated-password-value",
    include: ["DATABASE_URL", "BETTER_AUTH_SECRET", "XAI_API_KEY"],
    source: { DATABASE_URL: "postgres://secret-db-url", BETTER_AUTH_SECRET: "auth-secret-value", XAI_API_KEY: "" },
  });
  assert.equal("DATABASE_URL" in env, false);
  assert.equal(env.BETTER_AUTH_SECRET, "auth-secret-value");
  assert.equal(env.XAI_API_KEY, undefined);
  assert.equal(env.APP_PORT, "3000");
  // Without the secret of the site a copy gets a new one, never the public default of docker-compose.yml.
  const bare = buildEnv({ publicUrl: "https://copy.example", appPort: 3000, postgresPassword: "x", include: [], source: {} });
  assert.ok(bare.BETTER_AUTH_SECRET.length >= 40);
});

test("a copy gets every key that its data is sealed with, and never the schedule", () => {
  const compose = readFileSync("docker-compose.yml", "utf8");
  const names = [...compose.matchAll(/^ {6}([A-Z][A-Z0-9_]+): \$\{\1/gm)].map((match) => match[1]).filter((name) => name !== "POSTGRES_PASSWORD" && !name.startsWith("BETTER_AUTH_") || name === "BETTER_AUTH_SECRET");
  assert.ok(names.length > 10);
  for (const name of [...names, "TELEGRAM_TOKEN_KEY", "VVVION_MEMORY_ENCRYPTION_KEY", "RESEND_API_KEY", "GOOGLE_OAUTH_CLIENT_SECRET"]) assert.equal(envNameAllowed(name), true, name);
  for (const name of ["VVVION_SCHEDULER", "VVVION_BUILD_SHA", "DATABASE_URL_UNPOOLED", "DATABASE_SSL_NO_VERIFY"]) assert.equal(envNameAllowed(name), false, name);
});

test("a server that hides the database from outside still can start", () => {
  const facts = { os: "ubuntu", version: "24.04", arch: "x86_64", root: true, sudo: false, systemd: true, diskFree: 40 * 1024 ** 3, mem: 4 * 1024 ** 3, swap: 0, cores: 2, portBusy: true, mine: true, docker: "27", exists: true, reach: { db: false } };
  const again = evaluateProbe(facts, 15 * 1024 ** 3, true);
  assert.equal(again.canStart, true);
  assert.equal(again.checks.find((item) => item.key === "reach-db")?.level, "warn");
  assert.equal(evaluateProbe({ ...facts, mine: false }, 15 * 1024 ** 3, true).canStart, false);
});

test("host mask, public url and probe rules", () => {
  assert.equal(maskHost("203.0.113.10"), "203.0.113.x");
  assert.equal(publicUrlOk("https://copy.example"), true);
  assert.equal(publicUrlOk("http://127.0.0.1:3000"), false);
  assert.equal(publicUrlOk("http://203.0.113.10:3000"), true);
  const low = evaluateProbe({ os: "ubuntu", version: "22.04", arch: "x86_64", root: true, sudo: false, systemd: true, diskFree: 20 * 1024 ** 3, mem: 1024 ** 3, swap: 0, cores: 2, portBusy: false, mine: false, docker: "", exists: false, reach: {} }, 15 * 1024 ** 3, false);
  assert.equal(low.checks.find((item) => item.key === "mem")?.level, "warn");
  assert.equal(low.canStart, true);
});


test("backup schedule reflects both observed systemd timers", () => {
  const on = scheduleTimerState("UnitFileState=enabled\nLoadState=loaded\nActiveState=active\n", 0);
  const off = scheduleTimerState("LoadState=not-found\nActiveState=inactive\n", 1);
  const pending = scheduleTimerState("LoadState=loaded\r\nActiveState=inactive\r\nUnitFileState=enabled\r\n", 0);
  assert.equal(summarizeSchedule(on, on), "enabled");
  assert.equal(summarizeSchedule(off, off), "disabled");
  assert.equal(summarizeSchedule(on, off), "partial");
  assert.equal(summarizeSchedule(off, pending), "partial");
  assert.throws(() => scheduleTimerState("", 1), /не определилось/);
});

test("the key of sealed chats always travels with the database", () => {
  const form = { publicUrl: "https://copy.example", appPort: 3000, postgresPassword: "p", include: [], source: { VVVION_CHAT_KEY: "k".repeat(64), XAI_API_KEY: "x" } };
  assert.equal(buildEnv({ ...form, sourceDatabaseUrl: "postgres://u:p@h/d" }).VVVION_CHAT_KEY, "k".repeat(64));
  assert.equal(buildEnv({ ...form, sourceDatabaseUrl: "postgres://u:p@h/d" }).XAI_API_KEY, undefined);
  assert.equal(buildEnv(form).VVVION_CHAT_KEY, undefined);
});
