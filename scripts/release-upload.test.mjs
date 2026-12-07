import assert from "node:assert/strict";
import test from "node:test";
import { RELEASE_UPLOAD_CHUNK, releaseSizeOk } from "../src/lib/social/release-rules.ts";
import { ReleaseRequestError, sendReleaseParts } from "../src/lib/social/release-upload.ts";

test("release upload continues after an acknowledgment is lost or storage is unavailable", async () => {
  const step = RELEASE_UPLOAD_CHUNK;
  const file = new Blob([new Uint8Array(step * 2 + 25)]);
  let stored = step;
  const attempts = [];
  const progress = [];
  await sendReleaseParts(file, { received: stored, chunkBytes: step }, async (index, part) => {
    attempts.push(index);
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

test("200 MiB release is accepted and transported as exactly 100 bounded chunks", async () => {
  const step = RELEASE_UPLOAD_CHUNK;
  // Reuse immutable Blob storage rather than allocating a 200 MiB test buffer.
  const part = new Blob([new Uint8Array(step)]);
  const file = new Blob(Array(100).fill(part));
  // Regression: signed Android 4.0.2 was larger than the old 80 MiB cap.
  assert.equal(releaseSizeOk("android", 86_884_772), true);
  for (const platform of ["android", "windows"]) {
    assert.equal(releaseSizeOk(platform, file.size), true);
    for (const invalid of [file.size + 1, 0, -1, Infinity, NaN, step + 0.5]) {
      assert.equal(releaseSizeOk(platform, invalid), false);
    }
  }
  let received = 0;
  await sendReleaseParts(file, { received, chunkBytes: step }, async (index, chunk) => {
    assert.equal(chunk.size, step);
    assert.equal(index, received / step);
    received += chunk.size;
    return { received };
  }, async () => ({ received }), () => {});
  assert.equal(received, 200 * 1024 * 1024);
});
