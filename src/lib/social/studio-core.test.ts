import test from "node:test";
import { scenesOf } from "./studio-core.ts";

test("a story comes back as scenes, whatever marks the helper put before them", () => {
  const one = "Девочка в жёлтом плаще бежит по мокрой улице, камера летит рядом";
  assert.deepEqual(scenesOf(`<think>сначала подумаю над этим хорошенько</think>\n1. ${one}\n\n- ${one}\n**Сцена 3: ${one}**\nКоротко`), [one, one, one]);
  assert.deepEqual(scenesOf("Не могу"), []);
  assert.equal(scenesOf(Array(40).fill(one).join("\n")).length <= 12, true);
});
import assert from "node:assert/strict";
import { assertVideoOptions, fullPrompt, pollPath, providerError, readVideoStatus, remoteVideo, remoteVideoId, videoCaps, videoEndpoint, videoHeaders, videoInput, videoRequest, VIDEO_PROTOCOLS, type VideoSpec } from "./studio-core.ts";
import { PRESETS, presetWords, TEMPLATES } from "./studio-presets.ts";

const input = { model: "grok-imagine-video", prompt: "Море на закате", seconds: 8, aspect: "16:9", resolution: "720p", image: "" };
const PIC = "data:image/png;base64,AAAA";
const spec = (protocol: VideoSpec["protocol"], name = input.model, rest: Partial<VideoSpec> = {}): VideoSpec => ({ protocol, name, ...rest });
const body = (value: { body: string | FormData }) => JSON.parse(String(value.body));

test("input is validated before a paid request", () => {
  assert.equal(videoInput(input).prompt, "Море на закате");
  assert.throws(() => videoInput({ ...input, prompt: " " }));
  assert.throws(() => videoInput({ ...input, prompt: "а".repeat(4001) }));
  assert.throws(() => videoInput({ ...input, image: "https://example.com/a.png" }));
  assert.equal(videoInput({ ...input, image: "https://example.com/a.png" }, true).image, "https://example.com/a.png");
  assert.throws(() => videoInput({ ...input, image: "http://example.com/a.png" }, true));
  assert.throws(() => videoInput({ ...input, mode: "edit" }));
  assert.throws(() => assertVideoOptions(spec("xai"), videoInput({ ...input, seconds: 600 })));
  assert.throws(() => assertVideoOptions(spec("openai"), videoInput({ ...input, seconds: 5 })));
  assert.throws(() => assertVideoOptions(spec("openai"), videoInput({ ...input, last: PIC })));
  assert.throws(() => assertVideoOptions(spec("ark", "dreamina-seedance-2-5"), videoInput({ ...input, image: PIC, refs: [PIC] })));
  assert.doesNotThrow(() => assertVideoOptions(spec("xai"), videoInput(input)));
});
test("the first two formats are built from the same input", () => {
  const xai = videoRequest(spec("xai"), videoInput(input));
  assert.equal(xai.path, "/videos/generations");
  assert.deepEqual(body(xai), { model: input.model, prompt: input.prompt, duration: 8, resolution: "720p", aspect_ratio: "16:9" });
  const openai = videoRequest(spec("openai", "sora-2"), videoInput({ ...input, aspect: "9:16", image: PIC }));
  assert.equal(openai.path, "/videos");
  const form = openai.body as FormData;
  assert.equal(form.get("size"), "720x1280");
  assert.equal((form.get("input_reference") as File).size, 3);
});
test("frames, samples, edits and extensions follow the documents of each gateway", () => {
  const ends = body(videoRequest(spec("xai", "grok-imagine-video-1.5"), videoInput({ ...input, image: PIC, last: PIC })));
  assert.deepEqual([ends.image, ends.last_frame, ends.aspect_ratio], [{ url: PIC }, { url: PIC }, "16:9"]);
  const source = { remoteId: "video_1", url: "https://s.example/1.mp4" }, id = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(body(videoRequest(spec("xai"), videoInput({ ...input, mode: "extend", source: id }), source)).video, { url: source.url });
  assert.deepEqual(body(videoRequest(spec("openai", "sora-2"), videoInput({ ...input, mode: "edit", source: id }), source)).video, { id: "video_1" });
  const ark = body(videoRequest(spec("ark", "dreamina-seedance-2-5"), videoInput({ ...input, image: PIC, last: PIC, seed: 7, audio: false })));
  assert.deepEqual(ark.content.map((item: { role?: string }) => item.role), [undefined, "first_frame", "last_frame"]);
  assert.deepEqual([ark.ratio, ark.generate_audio, ark.seed], ["adaptive", false, 7]);
  const wan = videoRequest(spec("dashscope", "wan3.0-video"), videoInput({ ...input, refs: [PIC] }));
  assert.equal(wan.path, "/services/aigc/video-generation/video-synthesis");
  assert.deepEqual([body(wan).input.media[0].type, body(wan).parameters.resolution], ["reference_image", "720P"]);
  assert.equal(body(videoRequest(spec("minimax", "MiniMax-H3"), videoInput(input))).resolution, "768P");
  assert.equal(videoRequest(spec("kling", "kling-2.6"), videoInput({ ...input, image: PIC })).path, "/image-to-video/kling-2.6");
  assert.equal(body(videoRequest(spec("runway", "gen4.5"), videoInput(input))).ratio, "1280:720");
});
test("a gateway of many models takes the names of its fields from the settings", () => {
  const own = spec("fal", "fal-ai/kling/text", { imageModel: "fal-ai/kling/image", caps: { audio: true, fields: { last: "tail_image_url", durationText: true, resolution: "", extra: { cfg_scale: 0.5 } } } });
  const made = videoRequest(own, videoInput({ ...input, seconds: 5, image: PIC, last: PIC }));
  assert.equal(made.path, "/fal-ai/kling/image");
  assert.deepEqual(body(made), { prompt: input.prompt, duration: "5", aspect_ratio: "16:9", image_url: PIC, tail_image_url: PIC, generate_audio: true, cfg_scale: 0.5 });
  assert.equal(videoRequest(spec("replicate", "owner/model"), videoInput(input)).path, "/models/owner/model/predictions");
});
test("endpoints accept a pasted full path and refuse plain http", () => {
  assert.equal(videoEndpoint("https://api.x.ai/v1", "/videos/generations"), "https://api.x.ai/v1/videos/generations");
  assert.equal(videoEndpoint("https://api.x.ai/v1/videos/generations/", "/videos/abc"), "https://api.x.ai/v1/videos/abc");
  assert.equal(videoEndpoint("https://k.example", pollPath("kling", "12")), "https://k.example/tasks?task_ids=12");
  assert.throws(() => videoEndpoint("http://api.x.ai/v1", "/videos"));
  assert.equal(videoHeaders("fal", "k").authorization, "Key k");
  assert.equal(videoHeaders("dashscope", "k", true)["x-dashscope-async"], "enable");
});
test("the states of every gateway map to ours; keys never reach an error text", () => {
  assert.equal(readVideoStatus({ status: "pending" }).status, "running");
  assert.equal(readVideoStatus({ status: "in_progress" }).status, "running");
  const url = "https://v.example/1.mp4", done = { status: "done", url, error: "" };
  for (const payload of [
    { status: "done", video: { url } }, { status: "succeeded", content: { video_url: url } }, { output: { task_status: "SUCCEEDED", video_url: url } }, { task: { status: "succeeded", content: { url } } },
    { code: 0, message: "", data: [{ id: "1", status: "succeeded", outputs: [{ type: "video", url }] }] }, { status: "SUCCEEDED", output: [url] }, { status: "succeeded", output: url }, { status: "completed", video: { url } }, { video: { url } },
  ]) assert.deepEqual(readVideoStatus(payload), done, JSON.stringify(payload));
  assert.equal(readVideoStatus({ status: "COMPLETED", response_url: "https://q" }).status, "done");
  assert.equal(readVideoStatus({ status: "COMPLETED", error: "no luck" }).error, "no luck");
  assert.equal(readVideoStatus({ status: "expired" }).status, "failed");
  assert.equal(readVideoStatus({ status: "nsfw" }).status, "failed");
  assert.equal(readVideoStatus({ output: { task_status: "FAILED", message: "bad picture" } }).error, "bad picture");
  assert.equal(readVideoStatus(null).status, "running");
  assert.equal(remoteVideoId({ request_id: "a-1" }), "a-1");
  assert.equal(remoteVideoId({ request_id: "r", output: { task_id: "t-1", task_status: "PENDING" } }), "t-1");
  assert.equal(remoteVideoId({ id: "../x" }), "");
  assert.deepEqual(remoteVideo({ request_id: "q", status_url: "https://q/s", response_url: "https://q/r" }), { id: "q", poll: "https://q/s", result: "https://q/r" });
  assert.equal(providerError({ error: { message: "bad key xai-abcdef123456" } }), "bad key");
});
test("presets are plain words with names in three languages", () => {
  assert.equal(new Set(PRESETS.map((item) => item.id)).size, PRESETS.length);
  for (const item of PRESETS) assert.ok(item.words && item.name.ru && item.name.en && item.name.kk && /^[a-z0-9-]{2,40}$/.test(item.id), item.id);
  for (const item of TEMPLATES) for (const id of item.presets) assert.ok(presetWords([id]), `${item.id}: ${id}`);
  assert.equal(fullPrompt({ prompt: "Море.", presets: ["orbit"] }), "Море. The camera makes a full smooth 360-degree orbit around the subject");
  for (const protocol of VIDEO_PROTOCOLS) { const caps = videoCaps(spec(protocol, "any")); assert.ok(caps.seconds.length && caps.aspects.length && caps.resolutions.length, protocol); }
});
