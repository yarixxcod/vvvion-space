import { mobileError } from "./http.server";
import { spoken } from "./circle.server";

const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const word = (value: unknown, size: number) => (typeof value === "string" ? value.slice(0, size) : "");
const known = (value: unknown, what: string) => (typeof value === "string" && ID.test(value) ? value : mobileError(404, what));

/** Everything of "Досуг" for the app at one address: books, videos, games and podcasts. The music has its own one. */
export function leisureFor(userId: string, query: URLSearchParams) {
  return spoken<unknown>(async () => {
    const { loadAccess } = await import("@/lib/social/access");
    switch (query.get("what")) {
      case "books": {
        const { listShelfForActor } = await import("@/lib/books/shelf");
        const [books, access] = await Promise.all([listShelfForActor(userId, word(query.get("q"), 80), false), loadAccess(userId)]);
        return { admin: access.role === "admin", books: books.map((book) => ({
          id: book.id, title: book.title, author: book.author, format: book.format, file: book.fileName, words: book.words, chapters: book.chapters,
          chapter: book.chapter, ratio: book.ratio, owner: book.ownerName, mine: book.ownerId === userId, own: book.removable === true,
          cover: book.cover ? `/api/mobile/v1/play/books/${encodeURIComponent(book.id)}/cover` : null, at: book.addedAt,
        })) };
      }
      case "screen": {
        const { readScreenPage, SCREEN_PAGE_SIZE } = await import("@/lib/screen/screen.server");
        const access = await loadAccess(userId), admin = access.role === "admin", id = query.get("before") ?? "", at = query.get("at") ?? "";
        // The older ones are open only to administrators, the same as on the site.
        const from = admin && ID.test(id) && Number.isFinite(Date.parse(at)) ? { id, createdAt: at } : null;
        const rows = await readScreenPage(from, SCREEN_PAGE_SIZE + 1);
        return { admin, videos: rows.slice(0, SCREEN_PAGE_SIZE), more: admin && rows.length > SCREEN_PAGE_SIZE };
      }
      case "podcasts": return (await import("@/lib/podcasts/podcasts.server")).podcastsOf(userId);
      case "episodes": return { episodes: await (await import("@/lib/podcasts/podcasts.server")).podcastEpisodes(userId, word(query.get("id"), 64)) };
      case "find": return { found: await (await import("@/lib/podcasts/podcasts.server")).findPodcasts(userId, word(query.get("q"), 100)) };
      case "games": {
        const [{ readArena }, { readPurse, STALL }, { getSql }] = await Promise.all([import("@/lib/games/arena.server"), import("@/lib/games/payout"), import("@/lib/db")]);
        const sql = await getSql();
        const games = await import("@/lib/games/hidden.server");
        await games.openDay();
        return { ...(await readArena(sql, userId)), ...(await games.shownFor(userId)), stall: await readPurse(sql, userId, "stall", STALL.cap) };
      }
      case "career-top": return { leaders: await (await import("@/lib/career/career.server")).careerLeaders(await (await import("@/lib/db")).getSql(), userId) };
      case "novella": {
        // The words, the faces and the prices come from here, so a new chapter needs no new version of the app.
        const [story, faces, sound, rules] = await Promise.all([import("@/lib/novella/story-1.json"), import("@/lib/novella/faces.json"), import("@/lib/novella/sound.json"), import("@/lib/novella/novella")]);
        return { story: story.default, faces: faces.default, loops: sound.default.loops, dresses: rules.DRESSES, pays: rules.PAYS };
      }
      default: return mobileError(400, "Раздел не найден");
    }
  });
}

export function leisureAct(userId: string, body: Record<string, unknown>) {
  return spoken<unknown>(async () => {
    switch (body.action) {
      case "book-place": { const { placeOf } = await import("@/lib/books/shelf"); await (await import("@/lib/books/shelf.server")).keepPlace(userId, placeOf(body)); return { ok: true }; }
      case "book-share": return (await import("@/lib/books/shelf.server")).shareBook(userId, known(body.id, "Книга не найдена"));
      case "book-drop": await (await import("@/lib/books/shelf.server")).dropBook(userId, known(body.id, "Книга не найдена")); return { ok: true };
      case "book-part": {
        const reply = await (await import("@/lib/books/shelf.server")).bookPart(userId, body);
        const said = (await reply.json()) as { message?: string };
        return reply.ok ? said : mobileError(400, said.message || "Не удалось отправить книгу");
      }
      case "video-add": {
        const { parseVideoLink } = await import("@/lib/screen/parse");
        const link = parseVideoLink(word(body.url, 500));
        if (!link) return mobileError(400, "Нужна ссылка YouTube, Rutube или VK Видео");
        return { video: await (await import("@/lib/screen/screen.server")).addVideo(userId, link) };
      }
      case "video-drop": return (await import("@/lib/screen/screen.server")).dropVideo(userId, known(body.id, "Ролик не найден"));
      case "podcast-add": return (await import("@/lib/podcasts/podcasts.server")).subscribe(userId, word(body.feed, 1_500));
      case "podcast-drop": return (await import("@/lib/podcasts/podcasts.server")).unsubscribe(userId, word(body.id, 64));
      case "digest": return (await import("@/lib/podcasts/podcasts.server")).episodeDigest(userId, word(body.id, 64), body.lang === "en" || body.lang === "kk" ? body.lang : "ru");
      case "run-open": case "run-close": case "league": case "stall": return games(userId, body);
      case "game-hide": {
        await (await import("@/lib/social/access")).assertAdmin(userId);
        return { hidden: await (await import("@/lib/games/hidden.server")).hideGame(userId, body.id, body.hide === true) };
      }
      case "career-open": case "career": {
        await (await import("@/lib/games/hidden.server")).assertGameOpen(userId, "career");
        const [{ withTransaction }, { careerAsk, playCareer }] = await Promise.all([import("@/lib/db"), import("@/lib/career/career.server")]);
        const ask = body.action === "career" ? careerAsk(body) : null;
        return withTransaction((sql) => playCareer(sql, userId, ask));
      }
      case "novella-open": case "novella-keep": case "novella-buy": {
        await (await import("@/lib/games/hidden.server")).assertGameOpen(userId, "novella");
        const [{ withTransaction }, novella, text] = await Promise.all([import("@/lib/db"), import("@/lib/novella/novella.server"), import("@/lib/novella/story-1.json")]);
        const story = text.default as unknown as import("@/lib/novella/novella").Story;
        return withTransaction((sql) => body.action === "novella-open" ? novella.openNovella(sql, userId) : body.action === "novella-buy" ? novella.buyNovella(sql, userId, story, body.id) : novella.keepNovella(sql, userId, story, body));
      }
      default: return mobileError(400, "Действие не найдено");
    }
  });
}

/** The app plays by the same rules: it sends only the moves, and the server repeats the round and counts the prize. */
async function games(userId: string, body: Record<string, unknown>) {
  const [{ withTransaction }, { assertGameOpen, assertRunOpen }] = await Promise.all([import("@/lib/db"), import("@/lib/games/hidden.server")]);
  if (body.action === "stall") {
    await assertGameOpen(userId, "stall");
    const { settleStall, stallClaim } = await import("@/lib/games/payout");
    const claim = stallClaim(body);
    return withTransaction((sql) => settleStall(sql, userId, claim));
  }
  const arena = await import("@/lib/games/arena.server");
  if (body.action === "league") return withTransaction((sql) => arena.claimLeague(sql, userId));
  if (body.action === "run-open") {
    await assertRunOpen(userId, body);
    const { isRunGame } = await import("@/lib/games/run"), game = body.game;
    if (body.daily === true) return withTransaction((sql) => arena.startRun(sql, userId, { daily: true }));
    if (!isRunGame(game)) return mobileError(400, "Игра не найдена");
    return withTransaction((sql) => arena.startRun(sql, userId, { daily: false, game }));
  }
  const id = known(body.id, "Раунд не найден"), log = body.log;
  if (typeof log !== "string" || log.length > 40_000 || !/^[a-z0-9]*$/.test(log)) return mobileError(400, "Раунд не прошёл проверку");
  return withTransaction((sql) => arena.finishRun(sql, userId, id, log));
}
