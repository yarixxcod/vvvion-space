import test from "node:test";
import assert from "node:assert/strict";
import { assertVideoOptions, providerError, readVideoStatus, remoteVideoId, videoEndpoint, videoInput, videoRequest } from "./studio-core.ts";

const input = { model: "grok-imagine-video", prompt: "Море на закате", seconds: 8, aspect: "16:9", resolution: "720p", image: "" };

test("input is validated before a paid request", () => {
  assert.equal(videoInput(input).prompt, "Море на закате");
  assert.throws(() => videoInput({ ...input, prompt: " " }));
  assert.throws(() => videoInput({ ...input, prompt: "а".repeat(2001) }));
  assert.throws(() => videoInput({ ...input, image: "https://example.com/a.png" }));
  assert.throws(() => assertVideoOptions("xai", videoInput({ ...input, seconds: 600 })));
  assert.throws(() => assertVideoOptions("openai", videoInput({ ...input, seconds: 5 })));
  assert.doesNotThrow(() => assertVideoOptions("xai", videoInput(input)));
});
test("both provider formats are built from the same input", async () => {
  const xai = videoRequest("xai", videoInput(input));
  assert.equal(xai.path, "/videos/generations");
  assert.deepEqual(JSON.parse(String(xai.body)), { model: input.model, prompt: input.prompt, duration: 8, resolution: "720p", aspect_ratio: "16:9" });
  const openai = videoRequest("openai", videoInput({ ...input, aspect: "9:16", image: "data:image/png;base64,AAAA" }));
  assert.equal(openai.path, "/videos");
  const form = openai.body as FormData;
  assert.equal(form.get("size"), "720x1280");
  assert.equal((form.get("input_reference") as File).size, 3);
});
test("endpoints accept a pasted full path and refuse plain http", () => {
  assert.equal(videoEndpoint("https://api.x.ai/v1", "/videos/generations"), "https://api.x.ai/v1/videos/generations");
  assert.equal(videoEndpoint("https://api.x.ai/v1/videos/generations/", "/videos/abc"), "https://api.x.ai/v1/videos/abc");
  assert.throws(() => videoEndpoint("http://api.x.ai/v1", "/videos"));
});
test("provider states map to ours; keys never reach an error text", () => {
  assert.equal(readVideoStatus({ status: "pending" }).status, "running");
  assert.equal(readVideoStatus({ status: "in_progress" }).status, "running");
  assert.deepEqual(readVideoStatus({ status: "done", video: { url: "https://v.example/1.mp4" } }), { status: "done", url: "https://v.example/1.mp4", error: "" });
  assert.equal(readVideoStatus({ status: "completed" }).status, "done");
  assert.equal(readVideoStatus({ status: "expired" }).status, "failed");
  assert.equal(readVideoStatus(null).status, "running");
  assert.equal(remoteVideoId({ request_id: "a-1" }), "a-1");
  assert.equal(remoteVideoId({ id: "../x" }), "");
  assert.equal(providerError({ error: { message: "bad key xai-abcdef123456" } }), "bad key");
});
