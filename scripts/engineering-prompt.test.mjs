import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import { AGENT_CORE } from "../src/lib/ai/agent-prompt.ts";

function load(path, imports) {
  const output = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function("module", "exports", "require", output)(module, module.exports, (id) => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected import ${id}`);
    return imports[id];
  });
  return module.exports;
}

test("admin editing, immediate replica read, concurrent saves, and reset to code", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const migration = readFileSync("migrations/0085_agent_engineering_prompt.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);
  const sql = async (strings, ...values) =>
    (
      await db.query(
        strings.reduce((s, part, i) => s + (i ? "$" + i : "") + part, ""),
        values,
      )
    ).rows;
  const connect = () =>
    load("src/lib/ai/engineering-prompt.server.ts", {
      "@/lib/db": { getSql: async () => sql },
      "./agent-prompt": { AGENT_CORE },
    });
  const reader = connect();
  const writer = connect();
  const { revision, prompt, customized } = await reader.readEngineeringSettings();
  assert.equal(prompt, AGENT_CORE);
  assert.equal(customized, false);
  assert.equal(await reader.readEngineeringOverride(), null);
  for (const invalid of [" ", "x".repeat(12001), "bad\0", 5]) {
    assert.throws(() => writer.engineeringInput({ prompt: invalid, revision }));
  }
  assert.throws(() => writer.engineeringInput({ prompt: "valid", revision: null }));
  const results = await Promise.allSettled(
    ["  Новая инструкция\r\nВторая строка  ", "Another prompt"].map((value) =>
      writer.writeEngineeringSettings(writer.engineeringInput({ prompt: value, revision })),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const saved = results.find((r) => r.status === "fulfilled").value;
  assert.ok(["Новая инструкция\nВторая строка", "Another prompt"].includes(saved.prompt));
  assert.equal(await reader.readEngineeringOverride(), saved.prompt);
  assert.equal((await reader.readEngineeringSettings()).defaultPrompt, AGENT_CORE);
  const reset = await writer.writeEngineeringSettings(
    writer.engineeringInput({ prompt: null, revision: saved.revision }),
  );
  assert.equal(reset.prompt, AGENT_CORE);
  assert.equal(reset.customized, false);
  assert.equal(await reader.readEngineeringOverride(), null);
  await assert.rejects(
    writer.writeEngineeringSettings(writer.engineeringInput({ prompt: "stale tab", revision })),
    /уже изменил/,
  );
});

test("admin read and save register same-site auth middleware and require admin before touching settings", async () => {
  const authMiddleware = {};
  const calls = [];
  const builder = ({ method }) => ({
    middleware(supplied) {
      assert.deepEqual(supplied, [authMiddleware]);
      return this;
    },
    validator() {
      return this;
    },
    handler(fn) {
      calls.push(method);
      return fn;
    },
  });
  const api = load("src/lib/social/agent-prompt-admin.ts", {
    "@tanstack/react-start": { createServerFn: builder },
    "@tanstack/react-start/server": {
      setResponseHeader: (header, value) =>
        assert.deepEqual([header, value], ["Cache-Control", "private, no-store"]),
    },
    "@/lib/auth/middleware": { authMiddleware },
    "@/lib/social/access": {
      assertAdmin: async (id) => {
        if (id !== "admin") throw Error("forbidden");
      },
    },
    "@/lib/ai/engineering-prompt.server": {
      readEngineeringSettings: () => "current",
      engineeringInput: (input) => input,
      writeEngineeringSettings: (input) => input.prompt,
    },
  });
  assert.deepEqual(calls, ["GET", "POST"]);
  for (const userId of [undefined, "member"]) {
    await assert.rejects(api.getAdminAgentPrompt({ context: { userId } }), /forbidden/);
    await assert.rejects(
      api.saveAdminAgentPrompt({ context: { userId }, data: { prompt: "new", revision: "0" } }),
      /forbidden/,
    );
  }
  assert.equal(await api.getAdminAgentPrompt({ context: { userId: "admin" } }), "current");
  assert.equal(
    await api.saveAdminAgentPrompt({
      context: { userId: "admin" },
      data: { prompt: "new", revision: "0" },
    }),
    "new",
  );
});
