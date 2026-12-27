import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Guest-visible functions are intentional. Do not add an entry until its
// handler and any delegated checks have been reviewed.
const guest = new Map(Object.entries({
  "lib/release-remote.ts:fetchReleaseCommits": "Public release metadata only.",
  "lib/ai/share.ts:readSharedChat": "Published, token-gated chat snapshot.",
  "lib/app-data/readiness.ts:getConnectorReadiness": "Boolean for the request's connector header, not token contents.",
  "lib/books/shelf.ts:readSharedBook": "Shared book handle lookup.",
  "lib/landing-facts.ts:getLandingFacts": "No input, read only: currency by the caller's own country, Premium price, daily allowance, public bot name.",
  "lib/legal/documents.ts:listPublicLegal": "Published legal documents only.",
  "lib/mail/codes.ts:requestPasswordCode": "CAPTCHA and bounded reset-code issuance.",
  "lib/mail/codes.ts:confirmPasswordCode": "CAPTCHA and expiring one-time reset code.",
  "lib/music/lyrics.ts:findLyrics": "Public lookup.",
  "lib/social/admin.ts:listModels": "Public redacted catalog.",
  "lib/social/admin.ts:listImageModels": "Public redacted image catalog.",
  "lib/social/checkin.ts:claimCheckinLink": "Verified expiring claim capability and CAPTCHA.",
  "lib/social/disk.fn.ts:readPublicDisk": "Explicitly public files only.",
  "lib/social/feed.ts:readSharedPost": "Published post capability.",
  "lib/social/mega.ts:readPublicMega": "Explicitly public files only.",
  "lib/social/project-links.ts:readSharedProject": "Published project behind an unguessable link, shown in a sealed frame.",
  "lib/social/premium.ts:listFaceMarks": "Static public catalog.",
}));
const adminFiles = new Set(["lib/social/admin.ts", "lib/social/model-key-admin.ts", "lib/social/agent-prompt-admin.ts"]);
const seen = new Set();
const forgeCatalog = "lib/social/admin.ts:listForgeModels";
let seenForgeCatalog = false;
let count = 0;

test("all declared TanStack server functions have server session checks or a reviewed guest contract", () => {
  const errors = [];
  for (const path of readdirSync("src", { recursive: true }).filter((p) => /\.tsx?$/.test(p))) {
    const file = ts.createSourceFile(path, readFileSync(`src/${path}`, "utf8"), ts.ScriptTarget.Latest, true);
    const factories = new Set(["createServerFn"]);
    for (const stmt of file.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) || stmt.moduleSpecifier.text !== "@tanstack/react-start") continue;
      const named = stmt.importClause?.namedBindings;
      if (named && ts.isNamedImports(named)) for (const x of named.elements) {
        if ((x.propertyName ?? x.name).text === "createServerFn") factories.add(x.name.text);
      }
    }
    function walk(node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && factories.has(node.expression.text)) {
        count++;
        let top = node;
        let authenticated = false;
        let handler;
        while (ts.isPropertyAccessExpression(top.parent) && top.parent.expression === top &&
          ts.isCallExpression(top.parent.parent) && top.parent.parent.expression === top.parent) {
          const member = top.parent.name.text;
          top = top.parent.parent;
          if (member === "middleware") authenticated ||= top.arguments.some((x) =>
            ts.isArrayLiteralExpression(x) && x.elements.some((item) => ts.isIdentifier(item) && item.text === "authMiddleware"));
          if (member === "handler") handler = top.arguments[0];
        }
        const name = ts.isVariableDeclaration(top.parent) ? top.parent.name.getText(file) : "<unnamed>";
        const fn = `${path}:${name}`;
        if (!handler) errors.push(`${fn}: no analyzable handler`);
        if (!authenticated) {
          if (!guest.has(fn)) errors.push(`${fn}: requires server auth or a reviewed guest contract`);
          else seen.add(fn);
        } else if (fn === forgeCatalog) {
          // This redacted read is deliberately available to active members, not guests.
          seenForgeCatalog = true;
          const source = handler?.getText(file) ?? "";
          if (!/\bawait assertActive\(context\.userId\)/.test(source)
            || !/setResponseHeader\("Cache-Control", "private, no-store"\)/.test(source)
            || !/\.map\(\(\{ name, displayName, premiumOnly \}\) => \(\{ name, displayName, premiumOnly \}\)\)/.test(source)) {
            errors.push(`${fn}: missing active-account guard, no-store, or exact redacted fields`);
          }
        } else if (adminFiles.has(path) && name !== "getAccess" && !/\bassertAdmin\(context\.userId\)/.test(handler?.getText(file) ?? "")) {
          errors.push(`${fn}: missing explicit admin guard`);
        }
      }
      ts.forEachChild(node, walk);
    }
    walk(file);
  }
  assert.deepEqual(errors, []);
  assert.equal(seenForgeCatalog, true, "Forge member catalog contract must remain covered");
  assert.ok(count >= 280, `Unexpectedly small inventory: ${count}`);
  assert.deepEqual([...seen].sort(), [...guest.keys()].sort());
  console.log(`Reviewed server entry points: ${count} (${count - seen.size} with session middleware; ${seen.size} guest contracts)`);
});
