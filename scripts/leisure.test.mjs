import assert from "node:assert/strict";
import { createServer } from "vite";

/** "Досуг" for the app: books, videos, podcasts and games through one address, by the rules of the site. */
delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
process.env.BETTER_AUTH_SECRET = "leisure-test-secret-leisure-test-secret";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { leisureFor, leisureAct } = await vite.ssrLoadModule("/src/lib/mobile/leisure.server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { createRun } = await vite.ssrLoadModule("/src/lib/games/run.ts");
  const sql = await getSql();
  await sql`insert into "user" (id, name, email, "emailVerified") values ('la', 'A', 'la@example.test', true), ('lb', 'B', 'lb@example.test', true)`;
  const { loadAccess } = await vite.ssrLoadModule("/src/lib/social/access.ts");
  const roles = [(await loadAccess("la")).role, (await loadAccess("lb")).role];
  const ask = (user, text) => leisureFor(user, new URLSearchParams(text));
  const refused = (work, status) => assert.rejects(work, (error) => { assert.equal(error.status, status, error.message); return true; });

  // ---------- books ----------
  const text = Buffer.from("Глава 1\n\n" + "Жил-был маяк у самого моря. ".repeat(40));
  const { id: load } = await leisureAct("lb", { action: "book-part", op: "start", name: "маяк.txt", size: text.length });
  await leisureAct("lb", { action: "book-part", op: "chunk", id: load, index: 0, data: text.subarray(0, 500).toString("base64") });
  await refused(leisureAct("lb", { action: "book-part", op: "finish", id: load, format: "txt" }), 400);
  await refused(leisureAct("la", { action: "book-part", op: "chunk", id: load, index: 1, data: "AAAA" }), 400);
  await leisureAct("lb", { action: "book-part", op: "chunk", id: load, index: 1, data: text.subarray(500).toString("base64") });
  const { id: book } = await leisureAct("lb", { action: "book-part", op: "finish", id: load, name: "маяк.txt", title: "Маяк", format: "txt", words: 200, chapters: 1, cover: "data:image/png;base64,iVBORw0KGgo=" });
  let shelf = await ask("la", "what=books");
  assert.equal(shelf.books.length, 1);
  assert.match(shelf.books[0].cover, new RegExp(`play/books/${book}/cover$`));
  assert.equal(shelf.books[0].mine, false);
  assert.equal((await ask("lb", "what=books")).books[0].own, true);
  await leisureAct("la", { action: "book-place", id: book, chapter: 0, ratio: 0.4 });
  shelf = await ask("la", "what=books&q=%D0%BC%D0%B0%D1%8F");
  assert.equal(shelf.books[0].ratio, 0.4);
  assert.equal((await ask("la", "what=books&q=zzz")).books.length, 0);
  const { token } = await leisureAct("la", { action: "book-share", id: book });
  assert.equal((await leisureAct("lb", { action: "book-share", id: book })).token, token, "one book has one link");
  if (roles[0] !== "admin") await refused(leisureAct("la", { action: "book-drop", id: book }), 422);
  await leisureAct("lb", { action: "book-drop", id: book });
  assert.equal((await ask("lb", "what=books")).books.length, 0);
  await refused(leisureAct("lb", { action: "book-place", id: book, chapter: -1, ratio: 0 }), 422);

  // ---------- videos: only administrators change the shelf ----------
  const member = roles[1] === "admin" ? null : "lb";
  if (member) await refused(leisureAct(member, { action: "video-add", url: "https://youtu.be/dQw4w9WgXcQ" }), 422);
  await refused(leisureAct("la", { action: "video-add", url: "https://example.com/x" }), 400);
  await sql`insert into screen_videos (id, added_by, provider, external_id, embed_url, title, thumb) values ('00000000-0000-4000-8000-000000000001', 'la', 'youtube', 'abcdefghijk', 'https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0', 'Маяк', 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')`;
  const screen = await ask("lb", "what=screen");
  assert.equal(screen.videos.length, 1);
  assert.equal(screen.videos[0].provider, "youtube");

  // ---------- podcasts ----------
  assert.deepEqual(await ask("la", "what=podcasts"), { podcasts: [], episodes: [] });
  await refused(leisureAct("la", { action: "podcast-add", feed: "nonsense" }), 422);

  // ---------- games ----------
  const hall = await ask("la", "what=games");
  assert.equal(hall.triesLeft, 3);
  assert.equal(hall.stall.cap, 60);
  const open = await leisureAct("la", { action: "run-open", game: "slide" });
  const run = createRun("slide", open.seed);
  const gap = run.state.board.indexOf(0), near = [gap % 4 ? gap - 1 : gap + 1];
  assert.ok(run.play(String(near[0]).padStart(2, "0")));
  await sql`update game_runs set started_at = now() - interval '1 minute' where id = ${open.id}`;
  await refused(leisureAct("lb", { action: "run-close", id: open.id, log: run.log }), 422);
  const done = await leisureAct("la", { action: "run-close", id: open.id, log: run.log });
  assert.equal(done.won, false);
  await refused(leisureAct("la", { action: "run-close", id: open.id, log: run.log }), 422);
  await refused(leisureAct("la", { action: "run-close", id: open.id, log: "<x>" }), 400);
  await refused(leisureAct("la", { action: "run-open", game: "chess" }), 400);
  const daily = await leisureAct("la", { action: "run-open", daily: true });
  assert.equal(daily.game, hall.game);
  assert.equal((await ask("la", "what=games")).triesLeft, 2);
  const paid = await leisureAct("la", { action: "stall", amount: 4, ticket: "abcd1234" });
  assert.equal(paid.credited, true);
  assert.equal((await leisureAct("la", { action: "stall", amount: 4, ticket: "abcd1234" })).receipt, "duplicate");
  await refused(leisureAct("la", { action: "stall", amount: 500, ticket: "abcd1235" }), 422);
  await refused(leisureAct("la", { action: "stall", amount: 4, ticket: "abcd1236" }), 422);

  await refused(ask("la", "what=nothing"), 400);
  await refused(leisureAct("la", { action: "nothing" }), 400);
  console.log("leisure: ok");
} finally { await vite.close(); }
process.exit(0);
