import assert from "node:assert/strict";
import test from "node:test";
import { apiVideoInput, readSize, sizeOf, sourceId, videoId, videoObject } from "./video-wire.ts";
import { videoCaps } from "../social/studio-core.ts";

const caps = videoCaps({ name: "grok-imagine-video-1.5", protocol: "xai" });
const uuid = "e9a8316c-57a9-4862-94b2-c79c5cc71683";

test("a request in the words of different clients becomes the same input", () => {
  const openai = apiVideoInput({ model: "m1", prompt: "A cat walks", seconds: "8", size: "720x1280", input_reference: { image_url: "https://a.example/cat.png" } }, caps);
  assert.deepEqual([openai.seconds, openai.aspect, openai.resolution, openai.image], [8, "9:16", "720p", "https://a.example/cat.png"]);
  const other = apiVideoInput({ model: "m1", prompt: "A cat walks", duration: 8, aspect_ratio: "9:16", resolution: "720P", first_frame: "https://a.example/cat.png", last_frame: { url: "https://a.example/end.png" }, reference_images: [{ url: "https://a.example/r.png" }], generate_audio: false, camera: "dolly-in", negative_prompt: "blur", seed: 7 }, caps);
  assert.deepEqual([other.seconds, other.aspect, other.resolution, other.image, other.last, other.refs, other.audio, other.presets, other.negative, other.seed],
    [8, "9:16", "720p", "https://a.example/cat.png", "https://a.example/end.png", ["https://a.example/r.png"], false, ["dolly-in"], "blur", 7]);
});
test("missing values come from what the model can do", () => {
  const plain = apiVideoInput({ model: "m1", prompt: "A cat walks" }, { ...caps, seconds: [4, 8, 12], aspects: ["1:1"], resolutions: ["1080p"] });
  assert.deepEqual([plain.seconds, plain.aspect, plain.resolution, plain.mode], [4, "1:1", "1080p", "create"]);
});
test("sizes go both ways", () => {
  assert.deepEqual(readSize("1920x1080"), { aspect: "16:9", resolution: "1080p" });
  assert.deepEqual(readSize("1024*1792"), { aspect: "9:16", resolution: "1080p" });
  assert.equal(readSize("big"), null);
  assert.equal(sizeOf("16:9", "720p"), "1280x720");
  assert.equal(sizeOf("9:16", "1080p"), "1080x1920");
});
test("numbers of clips are read with the prefix and without it", () => {
  assert.equal(videoId(`video_${uuid}`), uuid);
  assert.equal(sourceId({ video: { id: `video_${uuid}` } }), uuid);
  assert.equal(sourceId({ video_id: uuid }), uuid);
  assert.equal(videoId("../etc"), "");
});
test("the answer tells the state in the words of OpenAI", () => {
  const job = { id: uuid, model: "m1", prompt: "p", seconds: 8, aspect: "16:9" as const, resolution: "720p" as const, status: "running" as const, error: "", createdAt: "2026-12-29T00:00:00Z", mode: "create" as const, presets: [], negative: "", seed: null, audio: true, starred: false, sourceId: null, board: "", waits: false, origin: "api" };
  const at = Date.parse(job.createdAt) + 60_000;
  assert.equal(videoObject(job, "https://x", at).status, "in_progress");
  assert.equal(videoObject(job, "https://x", at).url, null);
  const done = videoObject({ ...job, status: "done" }, "https://x", at);
  assert.deepEqual([done.status, done.progress, done.url, done.size], ["completed", 100, "https://x", "1280x720"]);
  assert.equal(videoObject({ ...job, status: "failed", error: "нет" }, "", at).error?.message, "нет");
});
