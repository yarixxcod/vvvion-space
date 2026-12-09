import assert from "node:assert/strict";
import test from "node:test";
import { slimPglite } from "./slim-function.mjs";

test("PGlite is only dropped from Production builds that have a database", () => {
  assert.equal(slimPglite({ VERCEL_ENV: "production", DATABASE_URL: "postgres://x" }), true);
  assert.equal(slimPglite({ VERCEL_ENV: "production", DATABASE_URL: "  " }), false);
  assert.equal(slimPglite({ VERCEL_ENV: "production" }), false);
  assert.equal(slimPglite({ VERCEL_ENV: "preview", DATABASE_URL: "postgres://x" }), false);
  assert.equal(slimPglite({ DATABASE_URL: "postgres://x" }), false);
});
