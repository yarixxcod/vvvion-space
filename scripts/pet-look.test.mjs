import assert from "node:assert/strict";
import { createServer } from "vite";

/** The look of the pet: a model draws it, only the code gets through, it is tied to the account. */
delete process.env.DATABASE_URL;
delete process.env.XAI_API_KEY;
process.env.PGLITE_DATA_DIR = "memory";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
process.env.BETTER_AUTH_SECRET = "look-test-secret-look-test-secret-look-t";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", plugins: [{ name: "no-network", enforce: "pre", transform: (code, id) => (id.includes("/security/net-guard.ts") ? code.replace("export async function publicFetch(", "export const publicFetch = (url: string, init?: RequestInit) => (globalThis as any).providerFetch(url, init);\nasync function guardedFetch(") : null) }] });
try {
  const look = await vite.ssrLoadModule("/src/lib/pet/look.server.ts"), pet = await vite.ssrLoadModule("/src/lib/pet/pet.server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const sql = await getSql();
  await sql`insert into "user" (id, name, email, "emailVerified") values ('la', 'A', 'la@example.test', true), ('lb', 'B', 'lb@example.test', true)`;
  await sql`insert into catalog_models (name) values ('service:look:pet'), ('plain')`;
  await sql`insert into catalog_providers (model_name, slot, base_url, api_key, model_id) values ('service:look:pet', 0, 'https://eyes.example.com/v1', 'k1', 'some-vl'), ('plain', 0, 'https://plain.example.com/v1', 'k2', 'plain')`;
  const asked = [];
  let slow = 1_500;
  let answer = () => new Response("no", { status: 500 });
  globalThis.providerFetch = async (url, init = {}) => { const path = String(url); if (!path.includes("example.com")) throw new Error(`unexpected ${path}`); asked.push({ path, body: JSON.parse(String(init.body)) }); await new Promise((done) => setTimeout(done, slow)); return answer(path); };
  const stream = (frames) => new Response(frames.map((delta) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`).join("") + `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  const until = async (who, id) => { for (let n = 0; n < 200; n++) { const job = await look.lookJob(who, id); if (job.state !== "drawing") return job; await new Promise((done) => setTimeout(done, 50)); } throw new Error("still drawing"); };
  const cat = ['{"k":"name","text":"Рыжий кот"}', '{"k":"skin","light":"#ffbb77","middle":"#ee8833","shade":"#994411"}', '{"k":"body","shape":"egg"}', '{"k":"part","at":"back","t":"path","d":"M20 50L24 8L52 30Z","fill":"#ee8833","mirror":true,"move":"sway","px":36,"py":40}', '{"k":"mouth","kind":"cat"}'].join("\n");

  // ---------- the thoughts of a model are not a drawing ----------
  answer = () => stream([{ reasoning_content: '{"k":"name","text":"из рассуждений"}' }, { content: '<think>{"k":"body","shape":"star"}' }, { content: "</think>Вот:\n" + cat.slice(0, 90) }, { content: cat.slice(90) }]);
  const picture = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(40).fill(1)]).toString("base64")}`;
  const started = await look.drawLook("la", "рыжий кот", picture);
  assert.equal(started.state, "drawing");
  assert.equal((await pet.petState("la")).drawing, started.id);
  await assert.rejects(look.drawLook("la", "ещё один", ""), /ещё меняется/);
  let done = await until("la", started.id);
  slow = 0;
  assert.deepEqual([done.state, done.title], ["ready", "Рыжий кот"]);
  assert.ok(done.code.some((item) => item.k === "body") && done.code.some((item) => item.k === "eyes") && done.code.filter((item) => item.k === "part").length === 1);
  assert.equal(asked[0].path, "https://eyes.example.com/v1/chat/completions");
  assert.equal(asked[0].body.model, "some-vl");
  assert.equal(asked[0].body.messages[1].content[1].image_url.url, picture);
  let state = await pet.petState("la");
  assert.deepEqual([state.look.id, state.drawing], [started.id, null], "it is worn at once and stays with the account");
  assert.equal((await pet.petState("lb")).look, null);
  await assert.rejects(look.lookJob("lb", started.id), /не найден/);
  await assert.rejects(pet.petAct("lb", { action: "look-wear", id: started.id }), /не найден/);
  assert.equal(JSON.stringify(await sql`select * from pet_looks`).includes("base64"), false, "the picture is not kept");

  // ---------- the usual one, back again, deleted ----------
  assert.equal((await pet.petAct("la", { action: "look-wear", id: "" })).look, null);
  assert.equal((await pet.petAct("la", { action: "look-wear", id: started.id })).look.title, "Рыжий кот");
  let shelf = await look.lookShelf("la");
  assert.deepEqual([shelf.looks.length, shelf.worn, shelf.left, shelf.limit], [1, started.id, 4, 5]);
  assert.equal((await pet.petAct("la", { action: "look-drop", id: started.id })).look, null);
  shelf = await look.lookShelf("la");
  assert.deepEqual([shelf.looks.length, shelf.worn, shelf.left], [0, null, 4], "a deleted one is still counted in the day");

  // ---------- one figure for the account: a chosen face takes the place of the look, which stays on the shelf ----------
  const settings = await vite.ssrLoadModule("/src/lib/ai/ai-settings.server.ts"), mobile = await vite.ssrLoadModule("/src/lib/mobile/ai-settings.server.ts");
  answer = () => Response.json({ choices: [{ message: { content: cat } }] });
  const second = await until("lb", (await look.drawLook("lb", "кот", "")).id);
  assert.equal((await mobile.aiSettingsFor("lb")).look.id, second.id, "the settings of the app know the look");
  await settings.writeAiSettings("lb", { voice: true });
  assert.equal((await settings.readWornLook("lb")).id, second.id, "another setting does not touch it");
  const bare = await mobile.aiSettingsAct("lb", { action: "save", face: "moon" });
  assert.deepEqual([bare.face, bare.look, (await pet.petState("lb")).look, (await look.lookShelf("lb")).looks.length], ["moon", null, null, 1]);

  // ---------- another model helps out, a failure is free, a refusal is told ----------
  answer = (path) => (path.includes("eyes") ? new Response("{}", { status: 500 }) : Response.json({ choices: [{ message: { content: `\`\`\`json\n${cat}\n\`\`\`` } }] }));
  done = await until("la", (await look.drawLook("la", "кот", "")).id);
  assert.equal(done.state, "ready", done.error);
  answer = () => Response.json({ choices: [{ message: { content: "Я не могу видеть картинки." } }] });
  done = await until("la", (await look.drawLook("la", "кот", "")).id);
  assert.deepEqual([done.state, /Не получилось/.test(done.error), (await look.lookShelf("la")).left], ["failed", true, 3]);
  answer = () => Response.json({ choices: [{ message: { content: '{"k":"refuse"}' } }] });
  done = await until("la", (await look.drawLook("la", "что-то плохое", "")).id);
  assert.ok(done.state === "failed" && /не могу/.test(done.error));
  assert.equal((await pet.petState("la")).look.title, "Рыжий кот", "the old look stays when a new one fails");

  // ---------- limits and bad input ----------
  await assert.rejects(look.drawLook("la", " ", ""), /Добавьте картинку/);
  for (const bad of ["data:image/svg+xml;base64,AAAA", "https://x.example/1.jpg", "data:image/png;base64,AAAAAAAAAAAAAAAAAAAA", 5]) await assert.rejects(look.drawLook("la", "", bad), /Картинка/);
  answer = () => Response.json({ choices: [{ message: { content: cat } }] });
  for (let n = 0; n < 3; n++) assert.equal((await until("la", (await look.drawLook("la", "кот", "")).id)).state, "ready");
  await assert.rejects(look.drawLook("la", "кот", ""), /5 за сутки/);
  await sql`update pet_looks set state = 'drawing', updated_at = now() - interval '10 minutes', created_at = now() - interval '2 days' where id = ${done.id}`;
  assert.equal((await look.lookJob("la", done.id)).state, "failed", "a lost drawing does not hang for ever");
  console.log("pet look: ok");
} finally { await vite.close(); }
