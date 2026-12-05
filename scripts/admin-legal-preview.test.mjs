import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, resolve) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  new Function("exports", "require", outputText)(exports, resolve);
  return exports;
}

test("legal preview is admin-only, normalizes unsaved documents without saving them", async () => {
  const docs = load("src/lib/legal/documents.server.ts", (id) => {
    if (id === "@/lib/db" || id === "./defaults.server") return {};
    return require(id);
  });
  let userId = "viewer";
  let assertions = 0;
  const legal = load("src/lib/legal/documents.ts", (id) => {
    if (id === "./documents.server") return docs;
    if (id === "@/lib/auth/middleware") return {};
    if (id === "@/lib/social/access") return {
      assertAdmin: async (id) => {
        assertions++;
        if (id !== "admin") throw new Error("Access denied");
      },
    };
    if (id === "@tanstack/react-start") return {
      createServerFn: () => {
        let validate = (data) => data;
        const api = {
          middleware: () => api,
          validator: (fn) => { validate = fn; return api; },
          handler: (fn) => (data) => fn({ context: { userId }, data: validate(data) }),
        };
        return api;
      },
    };
    return require(id);
  });
  const draft = { privacyHtml: "<h2>Privacy</h2><p>Unfinished", termsHtml: "<p><strong>Terms</strong></p>" };
  await assert.rejects(legal.previewLegalDraft(draft), /Access denied/);
  userId = "admin";
  assert.deepEqual(await legal.previewLegalDraft(draft), {
    privacyHtml: "<h2>Privacy</h2><p>Unfinished</p>",
    termsHtml: draft.termsHtml,
  });
  assert.equal(assertions, 2);
  assert.throws(() => legal.previewLegalDraft({ ...draft, termsHtml: "x".repeat(60_001) }), /60 000/);
});
