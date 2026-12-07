import test from "node:test";
import assert from "node:assert/strict";
import { parseReleaseCommits, releaseSubject, RELEASE_HISTORY_URL, releaseCommitUrl } from "../src/lib/release-commits.ts";
import { createReleaseReader } from "../src/lib/release-commits.server.ts";

const date = "2026-12-07T14:30:00Z";
const make = (sha, message) => ({
  sha: sha.repeat(40),
  html_url: "https://wrong.invalid",
  author: { login: "ignored" },
  commit: { committer: { date, email: "ignored@example.net" }, message },
});

test("commit feed exposes only safe bounded subjects, date and verified permalink identifiers", () => {
  const rows = [make("a", "  Исправили профиль ✨\n\nprivate body here"), make("a", "duplicate"),
    make("b", "Merge pull request #12"), make("c", "Ensure token: should-not-be-returned"),
    make("d", "https://name:pass@example.invalid"), make("e", "A\u202e B"), make("x", "Bad SHA")];
  assert.deepEqual(parseReleaseCommits(rows), [
    { sha: "a".repeat(40), date, subject: "Исправили профиль ✨" },
    { sha: "e".repeat(40), date, subject: "A B" },
  ]);
  assert.equal([...releaseSubject("🚀".repeat(200))].length, 160);
  assert.equal(releaseCommitUrl("a".repeat(40)), "https://github.com/yarixxcod/vvvion-space/commit/" + "a".repeat(40));
  assert.equal(RELEASE_HISTORY_URL, "https://github.com/yarixxcod/vvvion-space/commits/fix/vps-docker-runtime");
  assert.throws(() => parseReleaseCommits({ message: "rate limit" }), /Unexpected/);
});

test("canonical GitHub URL, single flight, ETag refresh and stale-on-error", async () => {
  let now = 0, count = 0;
  const read = createReleaseReader(async (input, init) => {
    count++;
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, "https://api.github.com/repos/yarixxcod/vvvion-space/commits");
    assert.equal(url.searchParams.get("sha"), "fix/vps-docker-runtime");
    assert.equal(url.searchParams.get("per_page"), "20");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.authorization, undefined);
    if (count === 1) return Response.json([make("a", "Update")], { headers: { etag: '"fixture"' } });
    assert.equal(init.headers["if-none-match"], '"fixture"');
    return count === 2 ? new Response(null, { status: 304 }) : new Response(null, { status: 403 });
  }, () => now);
  const initial = await Promise.all([read(), read(), read()]);
  assert.equal(count, 1);
  assert.equal(initial[0].status, "ok");
  now += 16 * 60_000;
  assert.equal((await read()).status, "stale");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await read()).status, "ok");
  now += 16 * 60_000;
  assert.equal((await read()).status, "stale");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await read()).commits[0].subject, "Update");
  assert.equal(count, 3);
});

test("rejects oversized or invalid cold feeds and uses negative cache", async () => {
  let calls = 0;
  const read = createReleaseReader(async () => {
    calls++;
    return new Response("[{}]", { headers: { "content-type": "application/json", "content-length": "1000000" } });
  });
  assert.deepEqual(await read(), { commits: [], status: "unavailable" });
  assert.deepEqual(await read(), { commits: [], status: "unavailable" });
  assert.equal(calls, 1);
});
