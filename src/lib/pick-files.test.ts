import assert from "node:assert/strict";
import test from "node:test";
import { filesAccept, galleryAccept } from "./pick-files.ts";

test("gallery and file manager get the right request", () => {
  assert.equal(galleryAccept(""), "image/*,video/*");
  assert.equal(galleryAccept("*/*"), "image/*,video/*");
  assert.equal(galleryAccept("image/jpeg,video/mp4,application/pdf,.zip"), "image/jpeg,video/mp4");
  assert.equal(galleryAccept(".apk,application/vnd.android.package-archive"), null);
  assert.equal(filesAccept(""), "*/*");
  assert.equal(filesAccept("image/*"), "image/*,application/octet-stream");
  assert.equal(filesAccept("image/png,.txt"), "image/png,.txt");
});
