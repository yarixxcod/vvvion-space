import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { buyNovella, keepNovella, openNovella } from "./novella.server.ts";
import { choose, compile, DRESSES, ENDINGS, forward, optionsOf, PAYS, replay, start, WINS, type Play, type Story } from "./novella.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const story = JSON.parse(read("./story-1.json")) as Story;
const paidIds = [...story.steps.flatMap((step) => (step.k === "ask" ? step.o.filter((one) => one.cost).map((one) => one.id) : [])), ...Object.keys(DRESSES).filter((id) => DRESSES[id]!.cost).map((id) => `wear-${id}`)];
let seed = 7;
const luck = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * n); };
function walk(owned: string[], pick: (ids: string[]) => string, look?: (play: Play) => void): Play {
  let play = start(story).play;
  look?.(play);
  while (!play.done) {
    const next = forward(story, play);
    if (next) play = next.play;
    else {
      const step = story.steps[play.at]!;
      const ids = step.k === "wear" ? step.items.filter((id) => !DRESSES[id]!.cost || owned.includes(`wear-${id}`)) : optionsOf(story, play).filter((one) => !one.closed && (!one.cost || owned.includes(one.id))).map((one) => one.id);
      assert.ok(ids.length, `no way on from ${play.at}`);
      play = choose(story, play, pick(ids), owned)!.play;
    }
    look?.(play);
  }
  return play;
}

test("the built story is the script", () => {
  assert.deepEqual(story, JSON.parse(JSON.stringify(compile(read("./story-1.txt")))));
  assert.throws(() => compile("- [a] выбор -> b"), /Строка 1/);
  assert.throws(() => compile("go nowhere"), /нет метки/);
});

test("every face, picture and sound of the story exists", () => {
  const faces = JSON.parse(read("./faces.json")) as Record<string, { emotions: string[] }>, files = new Set(readdirSync(new URL("../../../public/novella", import.meta.url)));
  const bare = new Set(faces.bare!.emotions);
  walk(paidIds, (ids) => ids[luck(ids.length)]!);
  for (const step of story.steps) {
    if (step.k === "bg") { assert.ok(files.has(`bg-${step.id}.webp`), step.id); for (const one of [step.m, step.a]) if (one) assert.ok(files.has(`${one}.m4a`), one); }
    if (step.k === "sfx" && step.id !== "flash") assert.ok(files.has(`${step.id}.m4a`), step.id);
    if (step.k === "say" && step.w) {
      assert.ok(faces[step.w]?.emotions.includes(step.e!), `${step.w} ${step.e}`);
      const voice = step.w === "sasha" ? "c" : ["alisa", "elena", "anna"].includes(step.w) ? "f" : "m";
      if (step.v) assert.ok(files.has(`v-${voice}-${step.v}.m4a`), `v-${voice}-${step.v}`);
      assert.ok(step.t.length <= 260, step.t);
    }
  }
  for (let i = 0; i < 300; i += 1) walk(paidIds, (ids) => ids[luck(ids.length)]!, (play) => { const step = story.steps[play.at]!; if (step.k === "say" && step.w === "dmitry" && play.bodies.dmitry === "bare") assert.ok(bare.has(step.e!), step.t); });
});

test("nobody gets stuck, every line can be read and every ending reached", () => {
  const seen = new Set<number>(), endings = new Set<string>(), wins = new Set<string>(), free = new Set<string>();
  for (let i = 0; i < 4_000; i += 1) {
    const end = walk(paidIds, (ids) => ids[luck(ids.length)]!, (play) => seen.add(play.at));
    endings.add(end.ending); end.wins.forEach((one) => wins.add(one));
  }
  for (let i = 0; i < 800; i += 1) free.add(walk([], (ids) => ids[luck(ids.length)]!).ending);
  assert.deepEqual([...endings].sort(), [...ENDINGS].sort());
  assert.deepEqual([...free].sort(), [...ENDINGS].sort(), "without a single Vubli all endings are open");
  assert.deepEqual([...wins].sort(), [...WINS].sort());
  story.steps.forEach((step, at) => { if (["say", "think", "ask", "wear", "chapter", "finish"].includes(step.k)) assert.ok(seen.has(at), `never shown: ${at} ${JSON.stringify(step).slice(0, 90)}`); });
});

test("a saved road leads to the same place", () => {
  const states: Play[] = [];
  walk(paidIds, (ids) => ids[luck(ids.length)]!, (play) => states.push(play));
  for (const play of states.filter((_, at) => at % 9 === 0)) assert.deepEqual(replay(story, play.picks, paidIds, play.at), play);
  assert.equal(replay(story, states.at(-1)!.picks, []) === null, states.at(-1)!.picks.some((id) => paidIds.includes(id) || paidIds.includes(`wear-${id}`)));
});

async function purse() {
  const db = new PGlite();
  await db.exec(`create table "user"(id text primary key); insert into "user" values ('a'); create table wallets(user_id text primary key, balance int not null, last_grant_at timestamptz);
    create table wallet_transfers(id text primary key, from_id text, to_id text, amount int not null, note text, created_at timestamptz default now());
    create table game_payouts(id text primary key, user_id text not null, amount int not null, game text, created_at timestamptz default now());`);
  await db.exec(readFileSync(new URL("../../../migrations/0141_novella.sql", import.meta.url), "utf8"));
  return { db, sql: { query: async <T,>(text: string, params?: unknown[]) => (await db.query<T>(text, params)).rows } };
}

test("the server pays once, sells once and believes nothing", async () => {
  const { db, sql } = await purse();
  const first = await openNovella(sql, "a");
  assert.deepEqual([first.save, first.balance, first.adult], [null, 1000, false]);
  await assert.rejects(keepNovella(sql, "a", story, { picks: [], at: 1 }), /18/);
  await keepNovella(sql, "a", story, { adult: true, look: { name: "Вера<script>", hair: "copper", eyes: "pink" } });
  assert.deepEqual((await openNovella(sql, "a")).look, { name: "Вераscript", hair: "copper", eyes: "green" });

  const rich = walk(paidIds, (ids) => ids.find((id) => ["night", "calld", "emerald", "boat"].includes(id)) ?? ids[0]!);
  await assert.rejects(keepNovella(sql, "a", story, { picks: rich.picks, at: rich.at }), /не сошлось/);
  await assert.rejects(buyNovella(sql, "a", story, "boat"), /нет/);
  const sold = await buyNovella(sql, "a", story, "balcony"); await buyNovella(sql, "a", story, "balcony");
  assert.deepEqual([sold.balance, (await openNovella(sql, "a")).balance, sold.owned], [980, 980, ["balcony"]]);

  const free = walk([], (ids) => (ids.includes("boat") ? "boat" : ids[0]!));
  const paid = await keepNovella(sql, "a", story, { picks: free.picks, at: free.at });
  assert.equal(paid.vub, 7 * PAYS.chapter + PAYS.finish + PAYS.ending + free.wins.reduce((sum, one) => sum + PAYS.wins[one]!, 0));
  assert.equal((await keepNovella(sql, "a", story, { picks: free.picks, at: free.at })).vub, 0);
  assert.equal((await keepNovella(sql, "a", story, { picks: [], at: -1 })).save, null);
  assert.equal((await keepNovella(sql, "a", story, { picks: free.picks, at: free.at })).vub, 0, "read again, it is not paid again");

  await db.exec("update wallets set balance = 3");
  await assert.rejects(buyNovella(sql, "a", story, "night"), /Не хватает/);
  assert.deepEqual((await openNovella(sql, "a")).owned, ["balcony"]);
  const all = 7 * PAYS.chapter + PAYS.finish + 4 * PAYS.ending + PAYS.all + Object.values(PAYS.wins).reduce((a, b) => a + b, 0);
  const cost = story.steps.reduce((sum, step) => sum + (step.k === "ask" ? step.o.reduce((n, one) => n + (one.cost ?? 0), 0) : 0), 0) + Object.values(DRESSES).reduce((n, one) => n + one.cost, 0);
  assert.ok(all < cost, `${all} < ${cost}`);
  assert.ok(existsSync(new URL("./sound.json", import.meta.url)));
  await db.close();
});
