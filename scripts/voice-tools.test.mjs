import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "vite";

/** Voice Studio against engines that only pretend: what is sent, what is kept and what is refused. */
delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
process.env.BETTER_AUTH_SECRET = "voice-tools-test-secret-voice-tools-test";
process.env.VVVION_CHAT_KEY = "ab".repeat(32);
for (const name of ["VVVION_FISH_API_KEY", "VVVION_VOICE_WORKER_URL"]) delete process.env[name];

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
const real = globalThis.fetch;
try {
  const { voiceMake, voiceState } = await vite.ssrLoadModule("/src/lib/voice-studio.server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const sql = await getSql();
  await sql`insert into "user" (id, name, email, "emailVerified") values ('va', 'A', 'va@example.test', true), ('vb', 'B', 'vb@example.test', true)`;
  const sound = (kind, seconds, extra = []) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`, ...extra, "-f", kind, "pipe:1"], { maxBuffer: 64 << 20 });
  const mp3 = sound("mp3", 2), calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url), method = init.method ?? "GET";
    if (!/elevenlabs|siliconflow|fish\.audio/.test(path)) throw new Error(`unexpected ${path}`);
    calls.push({ path, method, body: init.body });
    if (path.endsWith("/voices/add")) return Response.json({ voice_id: "temporary1" });
    if (method === "DELETE") return new Response("{}");
    if (path.includes("/text-to-voice/design")) return Response.json({ previews: [{ audio_base_64: mp3.toString("base64") }], text: "Words" });
    if (path.includes("/voices")) return Response.json({ voices: [{ voice_id: "readyvoice1", name: "Anna", labels: {} }] });
    return new Response(mp3, { headers: { "content-type": "audio/mpeg" } });
  };
  const ask = async (who, body) => { await sql`delete from chat_rate_windows`; return voiceMake(who, new Response(JSON.stringify(body)).body, new AbortController().signal); };
  const code = async (response) => `${response.status}:${(await response.json()).code}`;
  const long = sound("wav", 40).toString("base64"), clone = { text: "Привет", transcript: "Слова", consent: true, reference: long };

  assert.equal(await code(await ask("va", clone)), "503:unconfigured");
  await sql`insert into voice_engines (id, enabled, api_key) values ('siliconflow', true, 'sf-key')`;
  assert.deepEqual((await voiceState("va")).cloners, ["siliconflow"]);
  assert.equal(await code(await ask("va", { ...clone, consent: false })), "400:invalid");
  assert.equal(await code(await ask("va", { ...clone, reference: Buffer.from("x".repeat(200)).toString("base64") })), "400:reference");
  assert.equal(await code(await ask("va", { ...clone, reference: sound("wav", 1).toString("base64") })), "400:reference");
  assert.equal(await code(await ask("va", { ...clone, transcript: "" })), "400:words", "without recognition the words are asked for");
  const said = await ask("va", { ...clone, format: "wav" });
  assert.equal(said.status, 200);
  assert.equal(Buffer.from(await said.arrayBuffer()).subarray(0, 4).toString(), "RIFF");
  const sent = JSON.parse(calls.at(-1).body);
  assert.equal(sent.references[0].text, "Слова");
  const seconds = (Buffer.from(sent.references[0].audio.split(",")[1], "base64").length - 44) / 48_000;
  assert.ok(seconds > 3 && seconds <= 30, `${seconds} s went to the engine`);

  // A kept voice is sealed and belongs to one person.
  const kept = await (await ask("va", { mode: "sample-add", name: "Мой", transcript: "Секрет", consent: true, reference: long })).json();
  assert.equal(kept.samples[0].words, "Секрет");
  const [row] = await sql`select data, words from voice_samples where id = ${kept.id}`;
  assert.ok(row.data.startsWith("vvs1.") && row.words.startsWith("vvs1."), "the recording is sealed");
  assert.equal(await code(await ask("vb", { mode: "sample", id: kept.id })), "404:missing");
  assert.equal(await code(await ask("vb", { mode: "speak", voice: `own:${kept.id}`, text: "Привет" })), "404:missing");
  assert.equal((await ask("va", { mode: "sample", id: kept.id })).status, 200);
  assert.equal((await ask("va", { mode: "speak", voice: `own:${kept.id}`, text: "Привет" })).status, 200);
  const talk = await ask("va", { mode: "talk", lines: [{ voice: `own:${kept.id}`, text: "Первая" }, { voice: `own:${kept.id}`, text: "Вторая" }] });
  assert.equal(talk.status, 200);
  assert.equal(talk.headers.get("content-type"), "audio/mpeg");
  assert.equal(await code(await ask("va", { mode: "sound", text: "Дождь" })), "503:unconfigured");

  await sql`insert into voice_engines (id, enabled, api_key) values ('elevenlabs', true, 'el-key')`;
  assert.deepEqual((await voiceState("va")).tools, ["change", "sound", "clean", "design"]);
  assert.equal((await ask("va", { mode: "sound", text: "Дождь", seconds: 5, loop: true })).status, 200);
  assert.equal(JSON.parse(calls.at(-1).body).duration_seconds, 5);
  assert.equal((await ask("va", { mode: "clean", audio: long })).status, 200);
  assert.equal(await code(await ask("va", { mode: "change", voice: "elevenlabs:readyvoice1", audio: long })), "400:invalid", "consent is needed");
  assert.equal((await ask("va", { mode: "change", voice: `own:${kept.id}`, consent: true, audio: long })).status, 200);
  assert.equal(calls.at(-1).method, "DELETE", "the temporary voice is deleted");
  assert.equal((await (await ask("va", { mode: "design", text: "Старый сказочник с тёплым голосом" })).json()).variants.length, 1);
  assert.equal(await code(await ask("va", { mode: "format-disk" })), "400:invalid");
  assert.deepEqual((await (await ask("va", { mode: "sample-drop", id: kept.id })).json()).samples, []);
  console.log("Voice Studio: copy, kept voices, dialogue, change, sounds, cleaning and design passed.");
} finally {
  globalThis.fetch = real;
  await vite.close();
}
