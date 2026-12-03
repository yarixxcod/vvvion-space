import assert from "node:assert/strict";
import test from "node:test";
import { RELEASE_UPLOAD_CHUNK } from "../src/lib/social/release-rules.ts";
import { ReleaseRequestError, sendReleaseParts } from "../src/lib/social/release-upload.ts";

test("release upload continues after an acknowledgment is lost or storage is unavailable", async () => {
  const step = RELEASE_UPLOAD_CHUNK;
  const file = new Blob([new Uint8Array(step * 2 + 25)]);
  let stored = step;
  const attempts = [];
  const progress = [];
  await sendReleaseParts(file, { received: stored, chunkBytes: step }, async (index, part, report) => {
    attempts.push(index);
    report(part.size);
    if (index === 1) {
      stored += part.size;
      throw new ReleaseRequestError("Lost acknowledgment");
    }
    if (attempts.length === 2) throw new ReleaseRequestError("Storage unavailable", 503);
    stored += part.size;
    return { received: stored };
  }, async () => ({ received: stored }), (loaded) => progress.push(loaded), async () => {});
  assert.deepEqual(attempts, [1, 2, 2]);
  assert.equal(progress[0], step);
  assert.equal(progress.at(-1), file.size);
});

test("release upload rejects an incorrect progress cursor", async () => {
  const step = RELEASE_UPLOAD_CHUNK;
  const file = new Blob([new Uint8Array(step)]);
  const never = () => assert.fail();
  await assert.rejects(() => sendReleaseParts(file, { received: 100, chunkBytes: step }, never, never, never), /некорректный прогресс/);
});
