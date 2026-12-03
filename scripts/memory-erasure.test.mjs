import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const exports = {};
const { outputText } = ts.transpileModule(readFileSync("src/lib/ai/memory-erase.server.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
new Function("exports", "require", outputText)(exports, require);
const { eraseS3Memory } = exports;
const key = "vvvion-memory/v2/users/test-member/memory.json";
const signal = new AbortController().signal;

test("an unversioned object is deleted with object permissions alone", async () => {
  let calls = 0;
  await eraseS3Memory({
    async send(command, options) {
      calls++;
      assert.equal(command.constructor.name, "DeleteObjectCommand");
      assert.deepEqual(command.input, { Bucket: "fixture", Key: key });
      assert.equal(options.abortSignal, signal);
      return {};
    },
  }, "fixture", key, signal);
  assert.equal(calls, 1);
});

test("a versioned deletion cleans all exact-key versions before removing markers", async () => {
  const removed = [];
  const client = {
    async send(command) {
      const input = command.input;
      if (command.constructor.name === "DeleteObjectCommand") {
        if (!input.VersionId) return { DeleteMarker: true, VersionId: "marker-new" };
        assert.equal(input.Key, key);
        removed.push(input.VersionId);
        return {};
      }
      assert.equal(input.Prefix, key);
      if (!input.KeyMarker) return {
        Versions: [{ Key: key, VersionId: "payload-new" }],
        DeleteMarkers: [{ Key: key, VersionId: "marker-new" }],
        IsTruncated: true, NextKeyMarker: key, NextVersionIdMarker: "payload-new",
      };
      assert.equal(input.VersionIdMarker, "payload-new");
      return {
        Versions: [{ Key: key, VersionId: "payload-old" }, { Key: key + ".other", VersionId: "unrelated" }],
        DeleteMarkers: [{ Key: key, VersionId: "marker-old" }],
      };
    },
  };
  await eraseS3Memory(client, "fixture", key, signal);
  assert.deepEqual(removed, ["payload-new", "payload-old", "marker-new", "marker-old"]);
});

test("a marker by itself never counts as erasure when version listing is denied", async () => {
  const denied = Object.assign(new Error("Access denied"), { $metadata: { httpStatusCode: 403 } });
  const client = {
    async send(command) {
      if (command.constructor.name === "DeleteObjectCommand") return { DeleteMarker: true };
      throw denied;
    },
  };
  await assert.rejects(eraseS3Memory(client, "fixture", key, signal), denied);
});
