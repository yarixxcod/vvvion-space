import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { faceVersion, maybeMoves, motionUrl } from "./avatar-motion.ts";
import { makeMotion, movingKind } from "./avatar-motion.server.ts";
import { awayMonths, awayStep } from "./away-core.ts";

test("the address of a photo says whether it moves, and an old app sees an ordinary photo", () => {
  const at = Date.UTC(2027, 0, 1);
  const still = `/api/avatar/u1?v=${faceVersion(at, false)}`, moving = `/api/avatar/u1?v=${faceVersion(at, true)}`;
  assert.equal(motionUrl(still), null);
  assert.equal(motionUrl(moving), `${moving}&play=1`);
  assert.match(moving, /^\/api\/avatar\/[\w-]{1,128}(?:\?v=\d{6,})?$/);
  for (const other of [null, "", "https://example.com/api/avatar/u1?v=17987616000001", "https://lh3.googleusercontent.com/a.jpg"]) assert.equal(motionUrl(other), null);
  assert.ok(maybeMoves({ type: "image/gif" }) && maybeMoves({ type: "video/mp4" }) && maybeMoves({ type: "", name: "A.GIF" }));
  assert.ok(!maybeMoves({ type: "image/png" }) && !maybeMoves({ type: "", name: "a.png" }));
});

const has = spawnSync("ffmpeg", ["-version"]).status === 0;
test("a GIF and a video become a short silent square clip with a photo", { skip: !has }, async () => {
  const folder = mkdtempSync(join(tmpdir(), "face-test-"));
  const make = (name: string, args: string[]) => { execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args, join(folder, name)]); return readFileSync(join(folder, name)); };
  const gif = make("a.gif", ["-f", "lavfi", "-i", "testsrc2=size=120x200:rate=10:duration=1"]);
  const film = make("a.mp4", ["-f", "lavfi", "-i", "testsrc=size=320x180:rate=25:duration=12", "-f", "lavfi", "-i", "sine=d=12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-shortest"]);
  assert.deepEqual([movingKind(gif), movingKind(film), movingKind(Buffer.from("#!/bin/sh\necho 1234"))], ["gif", "mov", null]);
  for (const [source, seconds] of [[gif, 1], [film, 10]] as const) {
    const made = await makeMotion(source);
    assert.ok(made && made.clip.length < 1_900_000 && made.still[0] === 0xff && made.still.length < 140_000);
    writeFileSync(join(folder, "out.mp4"), made.clip);
    const facts = spawnSync("ffmpeg", ["-hide_banner", "-i", join(folder, "out.mp4")]).stderr.toString();
    assert.match(facts, /h264/); assert.match(facts, /400x400/); assert.doesNotMatch(facts, /Audio:/);
    const length = /Duration: 00:00:(\d+\.\d+)/.exec(facts)?.[1];
    assert.ok(Math.abs(Number(length) - seconds) < 0.4, `length ${length}`);
  }
  assert.equal(await makeMotion(Buffer.from("GIF89a broken file that is not a picture")), null);
  assert.equal(await makeMotion(Buffer.from("plain text, nothing to play here")), null);
});

test("nobody is deleted without a letter a month and a whole week before", () => {
  const day = 86_400_000, due = 100 * day;
  assert.equal(awayStep(due, 0, null, NaN), "wait");
  assert.equal(awayStep(due, 70 * day, null, NaN), "soon");
  assert.equal(awayStep(due, 80 * day, "soon", 70 * day), "wait");
  assert.equal(awayStep(due, 93 * day, "soon", 70 * day), "last");
  assert.equal(awayStep(due, 99 * day, "last", 93 * day), "wait");
  assert.equal(awayStep(due, 100 * day, "last", 93 * day), "erase");
  // The server slept through everything: the letters still come first.
  assert.equal(awayStep(due, 300 * day, null, NaN), "soon");
  assert.equal(awayStep(due, 301 * day, "soon", 300 * day), "last");
  assert.equal(awayStep(due, 305 * day, "last", 301 * day), "wait");
  assert.equal(awayStep(due, 308 * day, "last", 301 * day), "erase");
  // They came back.
  assert.equal(awayStep(200 * day, 101 * day, "last", 93 * day), "reset");
  assert.throws(() => awayMonths(1)); assert.throws(() => awayMonths("3")); assert.equal(awayMonths(0), 0);
});
