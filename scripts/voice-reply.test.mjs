import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import ts from "typescript";
import * as voice from "../src/lib/ai/voice-reply.ts";
import * as studio from "../src/lib/voice-studio.ts";
import * as diskPath from "../src/lib/social/disk-path.ts";

function load(path, mocks = {}) {
  const js = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(key => mocks[key] ?? {}, mod, mod.exports);
  return mod.exports;
}
const { readLimited } = load("src/lib/voice-studio.server.ts");
const tts = load("src/lib/ai/tts.server.ts");
const captured = [];
let rate = 200;
let room = true;
let configured = true;
let modelName = "tts-fixture";
const server = load("src/lib/ai/voice-reply.server.ts", {
  "node:child_process": { spawn },
  "@/lib/db": { getSql: async () => async () => configured ? [{ name: modelName, api_key: "synthetic-key", base_url: "https://fixture.invalid/v1", voice: "model-voice" }] : [] },
  "@/lib/ai/chat-rate.server": { checkChatRate: async () => rate },
  "@/lib/social/disk": { assertDiskRoom: async () => room ? null : "full", storeDiskVoice: async (owner, bytes) => { captured.push({ owner, bytes }); return "/api/disk/testfixtureaudio1234567"; } },
  "@/lib/social/disk-path": diskPath,
  "@/lib/voice-studio": studio,
  "@/lib/voice-studio.server": { readLimited },
  "./tts.server": tts,
  "./voice-reply": voice,
});
const media = format => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.6", "-f", format, "pipe:1"]);
const signal = AbortSignal.timeout(10_000);

test("per-owner automatic voice consent defaults off and does not leak to guests or another account", () => {
  const map = new Map();
  globalThis.localStorage = { getItem: key => map.get(key), setItem: (key,val) => map.set(key,val) };
  assert.equal(voice.readVoiceReplies("A"), "off");
  voice.writeVoiceReplies("A", "auto");
  assert.equal(voice.readVoiceReplies("A"), "auto");
  assert.equal(voice.readVoiceReplies("B"), "off");
  assert.equal(voice.readVoiceReplies(null), "off");
  voice.writeVoiceReplies("A", "off");
  assert.equal(voice.readVoiceReplies("A"), "off");
  delete globalThis.localStorage;
});

test("only short natural text is eligible, not links, code, lists, credentials or internal markers", () => {
  assert.equal(voice.voiceReplyInput("Ура! Ты молодец!"), "Ура! Ты молодец!");
  for (const str of ["https://example.test", "Список:\n1. Мясо", "Твой пароль: абв", "`let x=1;`", "a".repeat(401), "Ок! [[voice:calm]]"])
    assert.equal(voice.voiceReplyInput(str), null, str);
});

test("existing configured TTS is used once, real MP3 fixture converted to playable Ogg/Opus and stored under current user", async () => {
  const audio = media("mp3");
  const realFetch = globalThis.fetch;
  let call = 0;
  globalThis.fetch = async (url, init) => {
    call++;
    assert.equal(url, "https://fixture.invalid/v1/audio/speech");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.authorization, "Bearer synthetic-key");
    assert.deepEqual(JSON.parse(init.body), { model: "tts-fixture", input: "Отличная новость!", voice: "model-voice", response_format: "mp3" });
    return new Response(audio, { headers: { "content-type": "audio/mpeg" } });
  };
  try {
    const file = await server.makeVoiceReply("authenticated-fixture-owner", "Отличная новость!", "cheerful", signal);
    assert.equal(call, 1);
    assert.equal(file.mime, "audio/ogg");
    assert.equal(file.name, "voice.ogg");
    const stored = captured.at(-1);
    assert.equal(stored.owner, "authenticated-fixture-owner");
    assert.equal(voice.isOggOpus(stored.bytes), true);
    const codec = execFileSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", "pipe:0"], { input: stored.bytes }).toString().trim();
    assert.equal(codec, "opus");
    assert.equal(voice.isOggOpus(stored.bytes.subarray(0, 48)), false);
    assert.equal(await server.normalizeVoiceOgg(Buffer.from("not audio"), signal), undefined);
    assert.equal(await server.normalizeVoiceOgg(Buffer.alloc(5 * 1024 * 1024), signal), undefined);
  } finally { globalThis.fetch = realFetch; }
});

test("disabled/rate-limited/disk-full/unavailable service doesn't call provider; errors never burn a retry", async () => {
  const realFetch = globalThis.fetch;
  let call = 0;
  globalThis.fetch = async () => { call++; return new Response("busy", { status: 429 }); };
  try {
    assert.equal(await server.makeVoiceReply("", "Привет", "calm", signal), undefined);
    rate = 429;
    assert.equal(await server.makeVoiceReply("owner", "Привет", "calm", signal), undefined);
    rate = 200; room = false;
    assert.equal(await server.makeVoiceReply("owner", "Привет", "calm", signal), undefined);
    room = true; configured = false;
    assert.equal(await server.makeVoiceReply("owner", "Привет", "calm", signal), undefined);
    assert.equal(call, 0);
    configured = true;
    assert.equal(await server.makeVoiceReply("owner", "Привет", "calm", signal), undefined);
    assert.equal(call, 1);
  } finally { globalThis.fetch = realFetch; rate = 200; room = true; configured = true; }
});
