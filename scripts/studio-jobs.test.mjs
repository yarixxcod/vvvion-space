import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

const require = createRequire(import.meta.url);
const pg = new PGlite();
await pg.exec('create table "user"(id text primary key)');
await pg.exec(readFileSync("migrations/0100_studio_artifacts.sql", "utf8"));
await pg.exec(readFileSync("migrations/0100_studio_artifacts.sql", "utf8"));
await pg.exec(readFileSync("migrations/0109_kept_artifacts.sql", "utf8"));
await pg.exec(readFileSync("migrations/0109_kept_artifacts.sql", "utf8"));
await pg.exec(readFileSync("migrations/0125_connect_studio_voice.sql", "utf8"));
await pg.exec(`insert into "user" values ('anna'), ('boris'), ('root')`);
const over = (db) => Object.assign(async (strings, ...values) =>
  (await db.query(strings.reduce((text, part, i) => text + part + (i < values.length ? `$${i + 1}` : ""), ""), values)).rows, { query: async (text, values) => (await db.query(text, values)).rows });
const sql = over(pg);
const premium = new Set(["anna"]);
let caller = "root";
const files = [];

const createServerFn = () => {
  let validate = (value) => value;
  const chain = {
    middleware: () => chain,
    validator: (next) => ((validate = next), chain),
    handler: (run) => async (input) => run({ data: validate(input?.data), context: { userId: caller } }),
  };
  return chain;
};
const access = async (id) => ({ role: id === "root" ? "admin" : "member", banned: false });
const mocks = {
  "@tanstack/react-start": { createServerFn },
  "@/lib/auth/middleware": { authMiddleware: {} },
  "@/lib/db": { getSql: async () => sql, withTransaction: (run) => pg.transaction((tx) => run(over(tx))) },
  "@/lib/security/net-guard": { publicFetch: async (url) => (files.push(url), new Response(new Uint8Array(5_000))) },
  "@/lib/social/access": { assertActive: access, assertAdmin: async (id) => { if (id !== "root") throw new Error("Недостаточно прав"); return access(id); } },
  "@/lib/social/premium": { isPremium: async (id) => premium.has(id) },
  "@/lib/site-hosts": { MAIN_ORIGIN: "https://x.test" },
  "@/lib/storage/vvvion-s3.server": { configuredVvvionS3: () => null },
};
const cache = new Map();
function load(path) {
  if (cache.has(path)) return cache.get(path);
  const exports = {};
  cache.set(path, exports);
  const js = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("require", "exports", js)((id) => mocks[id] ?? (id.startsWith("./") ? load(`src/lib/social/${id.slice(2).replace(/\.ts$/, "")}.ts`) : id === "@/lib/social/kept-artifacts.server" ? load("src/lib/social/kept-artifacts.server.ts") : id === "@/lib/artifacts" ? {} : require(id)), exports);
  return exports;
}
const studio = load("src/lib/social/studio.server.ts");
const api = load("src/lib/social/studio.ts");
const saved = load("src/lib/social/saved-artifacts.ts");

const realTimer = globalThis.setTimeout;
const calls = [];
let reply = () => Response.json({ request_id: "remote-1" });
test.before(() => {
  // The background watcher is not awaited; polling is driven explicitly below.
  globalThis.setTimeout = (fn, ms, ...rest) => realTimer(fn, ms, ...rest).unref?.() ?? 0;
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return reply(String(url), init); };
});
test.after(async () => { globalThis.setTimeout = realTimer; await pg.close(); });

const input = { model: "video-1", prompt: "Маяк на закате", seconds: 8, aspect: "16:9", resolution: "720p", mode: "create", image: "", last: "", refs: [], source: "", negative: "", seed: null, audio: true, presets: [] };
const model = { name: "video-1", previousName: "", displayName: "Видео", baseUrl: "https://video.example/v1", apiKey: "secret-key", protocol: "xai", premiumOnly: true, dailyLimit: 2 };
const again = () => pg.exec("update video_jobs set checked_at = now() - interval '1 minute'");

test("only an administrator configures models, and a key never follows a changed address", async () => {
  caller = "anna";
  await assert.rejects(api.saveVideoModel({ data: model }), /прав/);
  caller = "root";
  const rows = await api.saveVideoModel({ data: model });
  assert.equal(rows[0].hasKey, true);
  assert.equal(JSON.stringify(rows).includes("secret-key"), false);
  assert.equal((await api.saveVideoModel({ data: { ...model, previousName: "video-1", apiKey: "" } }))[0].hasKey, true);
  assert.equal((await api.saveVideoModel({ data: { ...model, previousName: "video-1", apiKey: "", baseUrl: "https://other.example/v1" } }))[0].hasKey, false);
  assert.deepEqual(await studio.listVideoModels(), []);
  await api.saveVideoModel({ data: { ...model, previousName: "video-1" } });
  assert.equal((await studio.listVideoModels()).length, 1);
});
test("Premium and parameters are checked before the provider is called", async () => {
  await assert.rejects(studio.createVideoJob("boris", input), /Premium/);
  await assert.rejects(studio.createVideoJob("anna", { ...input, seconds: 99 }), /параметры/);
  await assert.rejects(studio.createVideoJob("anna", { ...input, model: "nope" }), /недоступна/);
  assert.equal(calls.length, 0);
});
test("a job goes from request to a private file, and refused jobs do not spend the limit", async () => {
  reply = () => Response.json({ error: { message: "quota secret Bearer abc" } }, { status: 402 });
  await studio.createVideoJob("anna", input);
  assert.equal((await studio.listVideoJobs("anna"))[0].status, "failed");
  reply = (url) => Response.json(url.endsWith("/generations") ? { request_id: "remote-1" } : { status: "pending" });
  const { id } = await studio.createVideoJob("anna", input);
  assert.equal(calls.at(-1).init.headers.authorization, "Bearer secret-key");
  await again();
  assert.equal((await studio.listVideoJobs("anna")).find((job) => job.id === id).status, "running");
  assert.equal((await studio.videoFile(new Request("https://x.test/a"), "anna", id)).status, 404);
  reply = () => Response.json({ status: "done", video: { url: "https://cdn.example/1.mp4" } });
  await again();
  const done = (await studio.listVideoJobs("anna")).find((job) => job.id === id);
  assert.equal(done.status, "done");
  assert.equal(JSON.stringify(done).includes("cdn.example"), false);
  const file = await studio.videoFile(new Request("https://x.test/a?download"), "anna", id);
  assert.equal(file.status, 200);
  assert.match(file.headers.get("content-disposition"), /^attachment/);
  assert.equal((await studio.videoFile(new Request("https://x.test/a"), "boris", id)).status, 404);
  assert.deepEqual(files, ["https://cdn.example/1.mp4"]);
  await assert.rejects(studio.deleteVideoJob("anna", id), /сутки/);
});
test("parallel requests cannot pass the daily limit", async () => {
  reply = () => Response.json({ request_id: "remote-2" });
  const results = await Promise.allSettled([1, 2, 3].map(() => studio.createVideoJob("anna", input)));
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.match(results.find((item) => item.status === "rejected").reason.message, /Лимит/);
});
test("a job without an answer ends after its deadline", async () => {
  await pg.exec("update video_jobs set started_at = now() - interval '2 hours', checked_at = now() - interval '1 hour' where status = 'running'");
  assert.ok((await studio.listVideoJobs("anna")).every((job) => ["done", "failed"].includes(job.status)));
});
test("saved artifacts are private, keep a given name and refresh their versions", async () => {
  const item = { key: "chat:html:a", title: "Страница", kind: "html", lang: "html", chatId: "chat", versions: [{ messageId: "m", at: 1, code: "<p>1</p>" }] };
  caller = "anna";
  await saved.saveArtifact({ data: item });
  const [first] = await saved.listSavedArtifacts();
  await saved.renameSavedArtifact({ data: { id: first.savedId, title: "Лендинг" } });
  await saved.saveArtifact({ data: { ...item, versions: [...item.versions, { messageId: "n", at: 2, code: "<p>2</p>" }] } });
  const rows = await saved.listSavedArtifacts();
  assert.deepEqual([rows.length, rows[0].title, rows[0].versions.length], [1, "Лендинг", 2]);
  caller = "boris";
  assert.deepEqual(await saved.listSavedArtifacts(), []);
  await saved.deleteSavedArtifact({ data: first.savedId });
  caller = "anna";
  assert.equal((await saved.listSavedArtifacts()).length, 1);
});

test("work kept by itself gives way, what a person kept never does", async () => {
  const kept = load("src/lib/social/kept-artifacts.server.ts");
  await pg.exec("delete from saved_artifacts");
  caller = "anna";
  const item = (key, more = {}) => ({ key, title: key, kind: "html", lang: "html", chatId: "", versions: [{ messageId: "m", at: 1, code: key }], auto: true, ...more });
  await kept.keepArtifact("anna", item("mine", { auto: false }));
  await kept.keepArtifact("anna", item("oldest"));
  await pg.exec("update saved_artifacts set updated_at = now() - interval '1 day'");
  await pg.query("insert into saved_artifacts (id, user_id, source_key, title, kind, versions, auto) select 'x' || n, 'anna', 'x' || n, 'x', 'code', '[]', false from generate_series(1, $1) n", [kept.MAX_ARTIFACTS - 2]);
  assert.equal(await kept.keepArtifact("anna", item("new")), true);
  assert.deepEqual((await pg.query("select source_key from saved_artifacts where source_key in ('mine', 'oldest', 'new') order by 1")).rows.map((row) => row.source_key), ["mine", "new"]);
  await pg.exec("update saved_artifacts set auto = false");
  assert.equal(await kept.keepArtifact("anna", item("more")), false);
  await assert.rejects(saved.saveArtifact({ data: item("hand", { auto: false }) }), /закончилось место/);
  assert.deepEqual(await saved.saveArtifact({ data: item("quiet") }), { ok: true });
  await assert.rejects(saved.saveArtifact({ data: item("forge:abcdefgh1") }), /Некорректный/, "server-made records are not written from a page");
});

test("a project grows by versions, and a file of the agent is kept once", async () => {
  const kept = load("src/lib/social/kept-artifacts.server.ts");
  await pg.exec("delete from saved_artifacts");
  caller = "boris";
  const step = (messageId, code, title = "Сайт") => kept.keepArtifact("boris", { key: "forge:abcdefgh1", title, kind: "html", lang: "html", chatId: "", auto: true, append: true, rename: true, versions: [{ messageId, at: 1, code }] });
  await step("a", "1");
  await step("a", "1 с правкой");
  await step("b", "2", "Сайт кофейни");
  const [project] = await saved.listSavedArtifacts();
  assert.deepEqual([project.title, project.auto, project.versions.map((version) => version.code)], ["Сайт кофейни", true, ["1 с правкой", "2"]]);
  const file = (name, id) => ({ id, name, url: `/api/disk/${id}`, bytes: 5, saved: true });
  await kept.keepAgentFiles("boris", [file("about.html", "aaaaaaaa1"), file("index.html", "aaaaaaaa2"), file("site.css", "aaaaaaaa3"), file("План.pptx", "aaaaaaaa4"), { name: "x.pdf", error: "нет места" }]);
  assert.deepEqual((await saved.listSavedArtifacts()).filter((row) => row.kind === "file").map((row) => row.title).sort(), ["index.html", "План.pptx"]);
});
