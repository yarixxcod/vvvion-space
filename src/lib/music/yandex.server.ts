import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { Client, type DownloadInfo } from "@dvxch/yandex-music";
import { getSql } from "@/lib/db";
import { artistKey } from "./wiki";
import { bestVariant, bigPicture, coverOf, pictureAddress, yandexLink, yandexPicture, yandexSong, yandexSongs, type YandexFace, type YandexSong, type YandexState } from "./yandex-core";
import { codeOf, openFile, Plain } from "./yandex-file";

/**
 * Yandex Music of one person. An administrator connects an own account, and only that administrator hears it:
 * every question here begins with the person who asks, and there is no row that serves anyone else.
 */
type Row = { token: string; renew: string; login: string; plus: boolean; shown: boolean; trouble: string; waiting: string; until: string | null };

function key() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) throw new Error("На сервере не настроен ключ шифрования");
  return createHash("sha256").update("vvvion.music.yandex.v1\0").update(secret).digest();
}
export function sealFor(userId: string, text: string): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(userId));
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
}
export function openFor(userId: string, sealed: string): string {
  const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
  if (iv?.length !== 12 || tag?.length !== 16 || !data?.length) return "";
  try {
    const open = createDecipheriv("aes-256-gcm", key(), iv);
    open.setAAD(Buffer.from(userId)); open.setAuthTag(tag);
    return Buffer.concat([open.update(data), open.final()]).toString("utf8");
  } catch { return ""; }
}

async function rowOf(userId: string): Promise<Row | null> {
  const sql = await getSql();
  // Whoever is no longer an administrator loses it at once.
  const [row] = await sql<Row>`select y.token, y.renew, y.login, y.plus, y.shown, y.trouble, y.waiting, y.waiting_until::text as until from music_yandex y
    join members m on m.user_id = y.user_id and m.role = 'admin' and m.banned_at is null where y.user_id = ${userId}`;
  return row ?? null;
}
export async function yandexState(userId: string): Promise<YandexState> {
  const row = await rowOf(userId);
  return { connected: Boolean(row?.token), shown: row?.shown ?? true, login: row?.login ?? "", plus: row?.plus ?? false, trouble: row?.trouble ?? "", waiting: Boolean(row?.waiting && row.until && Date.parse(row.until) > Date.now()) };
}
export async function yandexOn(userId: string): Promise<boolean> { const row = await rowOf(userId); return Boolean(row?.token && row.shown); }

/** A word for the person about what went wrong. Nothing of the answer itself: it may hold the token. */
function said(error: unknown): string {
  const name = error instanceof Error ? error.constructor.name : "";
  const status = (error as { status?: number } | null)?.status;
  if (status === 451 || /region|legal/i.test(name)) return "Яндекс не отвечает из страны, где стоит сервер";
  if (status === 401 || /Unauthorized/.test(name)) return "Вход больше не действует. Подключите аккаунт заново";
  if (status === 403 || /Forbidden/.test(name)) return "Яндекс закрыл этому аккаунту доступ к Музыке";
  if (status === 429 || /TooMany/.test(name)) return "Слишком много запросов. Подождите немного";
  if (/Timeout|Network|TimedOut/i.test(name)) return "Яндекс не ответил";
  return "Яндекс ответил ошибкой";
}
async function note(userId: string, trouble: string) { const sql = await getSql(); await sql`update music_yandex set trouble = ${trouble}, updated_at = now() where user_id = ${userId} and trouble <> ${trouble}`.catch(() => undefined); }

const SETTINGS = { timeout: 9_000, retries: 1, language: "ru" } as const;
const clients = new Map<string, { token: string; client: Client }>();
async function clientOf(userId: string, always = false): Promise<Client | null> {
  const row = await rowOf(userId);
  if (!row?.token || (!always && !row.shown)) return null;
  const token = openFor(userId, row.token);
  if (!token) { await note(userId, "Сохранённый вход не читается. Подключите аккаунт заново"); return null; }
  const have = clients.get(userId);
  if (have?.token === token) return have.client;
  const renew = row.renew ? openFor(userId, row.renew) : "";
  const client: Client = new Client({ ...SETTINGS, token, onUnauthorized: async () => {
    if (!renew) return undefined;
    try {
      const next = await client.refreshAccessToken(renew);
      if (!next.accessToken) return undefined;
      const sql = await getSql();
      await sql`update music_yandex set token = ${sealFor(userId, next.accessToken)}, renew = ${sealFor(userId, next.refreshToken || renew)}, updated_at = now() where user_id = ${userId}`;
      return next.accessToken;
    } catch { return undefined; }
  } });
  clients.set(userId, { token, client });
  return client;
}

// ---------- the account ----------

/** The code is shown to the person, and the secret half of it stays here. */
export async function beginLogin(userId: string): Promise<{ code: string; url: string; every: number; seconds: number }> {
  let given;
  try { given = await new Client(SETTINGS).requestDeviceCode(undefined, "VVVion"); } catch (error) { throw new Error(said(error), { cause: undefined }); }
  const address = yandexPage(given.verificationUrl);
  if (!given.deviceCode || !given.userCode || !address) throw new Error("Яндекс не дал код. Попробуйте позже");
  const seconds = Math.min(Math.max(given.expiresIn ?? 300, 60), 1_800);
  const sql = await getSql();
  await sql`insert into music_yandex (user_id, waiting, waiting_until) values (${userId}, ${sealFor(userId, given.deviceCode)}, now() + ${seconds}::int * interval '1 second')
    on conflict (user_id) do update set waiting = excluded.waiting, waiting_until = excluded.waiting_until, updated_at = now()`;
  return { code: given.userCode, url: address, every: Math.min(Math.max(given.interval ?? 5, 3), 30), seconds };
}
export function yandexPage(value: unknown): string {
  try { const url = new URL(typeof value === "string" ? value : ""); return url.protocol === "https:" && /(?:^|\.)(?:yandex\.(?:ru|com|kz)|ya\.ru)$/.test(url.hostname) ? url.href : ""; } catch { return ""; }
}
export async function pollLogin(userId: string): Promise<{ done: boolean; state: YandexState }> {
  const row = await rowOf(userId);
  const device = row?.waiting && row.until && Date.parse(row.until) > Date.now() ? openFor(userId, row.waiting) : "";
  if (!device) throw new Error("Код устарел. Получите новый");
  let token;
  try { token = await new Client(SETTINGS).pollDeviceToken(device); } catch (error) {
    const sql = await getSql();
    if (/DeviceAuth/.test(error instanceof Error ? error.constructor.name : "")) { await sql`update music_yandex set waiting = '', waiting_until = null where user_id = ${userId}`; throw new Error("Яндекс не подтвердил вход. Получите новый код", { cause: undefined }); }
    return { done: false, state: await yandexState(userId) };
  }
  if (!token?.accessToken) return { done: false, state: await yandexState(userId) };
  const sql = await getSql();
  await sql`update music_yandex set token = ${sealFor(userId, token.accessToken)}, renew = ${token.refreshToken ? sealFor(userId, token.refreshToken) : ""}, waiting = '', waiting_until = null, shown = true, trouble = '', connected_at = now(), updated_at = now() where user_id = ${userId}`;
  clients.delete(userId); forgetKept(userId);
  return { done: true, state: await yandexState(userId) };
}
export async function showYandex(userId: string, on: boolean) { const sql = await getSql(); await sql`update music_yandex set shown = ${on}, updated_at = now() where user_id = ${userId}`; }
/** Nothing of the account is left here. */
export async function dropYandex(userId: string) {
  const sql = await getSql();
  await sql`delete from music_yandex where user_id = ${userId}`;
  await sql`delete from music_plays where user_id = ${userId} and src like '/api/yandex/%'`;
  clients.delete(userId); forgetKept(userId);
}
export type YandexCheck = { name: string; ok: boolean; text: string };
/** Asks everything the music needs, step by step, so that it is seen at once what does not work from this server. */
export async function checkYandex(userId: string): Promise<YandexCheck[]> {
  const client = await clientOf(userId, true);
  if (!client) return [{ name: "Вход", ok: false, text: "Аккаунт не подключён" }];
  const out: YandexCheck[] = [];
  const step = async (name: string, work: () => Promise<string>) => { try { out.push({ name, ok: true, text: await work() }); return true; } catch (error) { out.push({ name, ok: false, text: error instanceof Plain ? error.message : said(error) }); return false; } };
  let first: YandexSong | undefined;
  if (await step("Аккаунт", async () => {
    const status = await client.accountStatus();
    const login = status?.account?.login ?? "", plus = Boolean(status?.plus?.hasPlus);
    const sql = await getSql();
    await sql`update music_yandex set login = ${login.slice(0, 120)}, plus = ${plus}, updated_at = now() where user_id = ${userId}`;
    return [login, plus ? "подписка есть" : "подписки нет"].filter(Boolean).join(", ");
  })) {
    await step("Чарт", async () => { const songs = await chartFrom(client); first = songs[0]; if (!first) throw new Plain("Чарт пуст"); return `Песен: ${songs.length}`; });
    await step("Поиск", async () => { const found = await client.search("Кино", false, "track"); const songs = yandexSongs(found?.tracks?.results); if (!songs.length) throw new Plain("Ничего не нашлось"); return "Работает"; });
    await step("Обложки", async () => {
      const track = (await client.chart())?.chart?.tracks?.[0]?.track, found = track ? coverOf(track) : undefined;
      if (!found) throw new Plain(`Адрес не понят: ${String(track?.coverUri ?? "пусто").slice(0, 90)}`);
      for (const side of [400, 1000]) {
        const answer = await openFile(new URL(pictureAddress(found, side)), { signal: AbortSignal.timeout(9_000) });
        await answer.body?.cancel();
        if (!answer.ok) throw new Plain(`Картинка ${side}×${side} не открылась (${answer.status})`);
      }
      return "Открываются";
    });
    if (first) {
      const id = first.src.slice(first.src.lastIndexOf("/") + 1);
      let rows: DownloadInfo[] = [], best: DownloadInfo | null = null, link: URL | null = null;
      const part = (name: string, work: () => Promise<string>) => step(name, async () => { try { return await work(); } catch (error) { throw error instanceof Plain ? error : new Plain(`${said(error)} (${codeOf(error)})`); } });
      const files = await part("Список файлов", async () => {
        rows = await client.tracksDownloadInfo(id);
        best = bestVariant(rows);
        if (!best) throw new Plain("Яндекс не дал ни одного файла");
        return [...new Set(rows.map((row) => [row.codec, row.bitrateInKbps, row.preview ? "отрывок" : ""].filter(Boolean).join(" ")))].slice(0, 6).join(", ");
      });
      const linked = files && await part("Ссылка", async () => { link = yandexLink(await best!.getDirectLink()); if (!link) throw new Plain("Незнакомый адрес файла"); return "Получена"; });
      if (linked) await part("Звук", async () => {
        const answer = await openFile(link!, { headers: { range: "bytes=0-1023" }, signal: AbortSignal.timeout(9_000) });
        await answer.body?.cancel();
        if (!answer.ok) throw new Plain(`Файл не открылся (${answer.status})`);
        if (best!.preview) throw new Plain("Только отрывки: нужна подписка");
        return "Песни играют целиком";
      });
    }
  }
  await note(userId, out.find((row) => !row.ok)?.text ?? "");
  return out;
}
// ---------- the music ----------

const kept = new Map<string, { at: number; value: Promise<unknown> }>();
function forgetKept(userId: string) { for (const name of kept.keys()) if (name.startsWith(`${userId}|`)) kept.delete(name); }
function keep<T>(userId: string, name: string, minutes: number, work: () => Promise<T>): Promise<T> {
  const full = `${userId}|${name}`, have = kept.get(full);
  if (have && Date.now() - have.at < minutes * 60_000) return have.value as Promise<T>;
  const value = work();
  kept.set(full, { at: Date.now(), value });
  value.catch(() => { if (kept.get(full)?.value === value) kept.delete(full); });
  if (kept.size > 1_000) for (const old of [...kept.keys()].slice(0, 200)) kept.delete(old);
  return value;
}
async function ask<T>(userId: string, work: (client: Client) => Promise<T>, none: T): Promise<T> {
  const client = await clientOf(userId);
  if (!client) return none;
  try { return await work(client); } catch (error) { const words = said(error); await note(userId, words); throw new Error(words, { cause: undefined }); }
}
async function chartFrom(client: Client): Promise<YandexSong[]> {
  const info = await client.chart();
  return yandexSongs((info?.chart?.tracks ?? []).map((row) => row.track));
}
const faceOf = (artist: { name?: string; cover?: { uri?: string } } | null | undefined): YandexFace | null => (artist?.name ? { name: artist.name.slice(0, 120), image: yandexPicture(artist.cover?.uri, 400) } : null);

export type YandexShelf = { on: boolean; chart: YandexSong[]; fresh: { id: string; name: string; artist: string; image: string }[]; liked: number };
export async function yandexShelf(userId: string): Promise<YandexShelf> {
  const off: YandexShelf = { on: false, chart: [], fresh: [], liked: 0 };
  if (!(await yandexOn(userId))) return off;
  const [chart, fresh, liked] = await Promise.all([
    keep(userId, "chart", 30, () => ask(userId, chartFrom, [])),
    keep(userId, "fresh", 60, () => ask(userId, async (client) => {
      const ids = (await client.newReleases())?.newReleases?.slice(0, 14) ?? [];
      const albums = ids.length ? await client.albums(ids) : [];
      return albums.flatMap((album) => (album.id && album.title ? [{ id: String(album.id), name: album.title.slice(0, 120), artist: (album.artists ?? []).map((one) => one.name).filter(Boolean).join(", ").slice(0, 120), image: yandexPicture(album.coverUri, 400) }] : []));
    }, [])).catch(() => []),
    likedIds(userId).then((ids) => ids.length).catch(() => 0),
  ]);
  return { on: true, chart, fresh, liked };
}
const likedIds = (userId: string) => keep(userId, "liked", 5, () => ask(userId, async (client) => { if (client.accountUid === undefined) await client.init(); return ((await client.usersLikesTracks())?.tracks ?? []).map((row) => String(row.id ?? "")).filter((id) => /^\d+$/.test(id)); }, [] as string[]));

export async function yandexSearch(userId: string, raw: unknown): Promise<{ songs: YandexSong[]; artists: YandexFace[] }> {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  if (text.length < 2) return { songs: [], artists: [] };
  return keep(userId, `find:${text.toLocaleLowerCase("ru")}`, 15, () => ask(userId, async (client) => {
    const found = await client.search(text);
    return { songs: yandexSongs(found?.tracks?.results).slice(0, 40), artists: (found?.artists?.results ?? []).map(faceOf).filter((row) => row !== null).slice(0, 8) };
  }, { songs: [], artists: [] }));
}
/** "pick": album:<id>, liked or wave. */
export async function yandexPick(userId: string, pick: unknown): Promise<YandexSong[]> {
  const text = typeof pick === "string" ? pick : "";
  const album = /^album:(\d{1,12})$/.exec(text)?.[1];
  if (album) return keep(userId, text, 60, () => ask(userId, async (client) => yandexSongs((await client.albumsWithTracks(album))?.volumes?.flat()), []));
  if (text !== "liked") return [];
  const ids = (await likedIds(userId)).slice(0, 300);
  return ids.length ? keep(userId, `liked:${ids[0]}:${ids.length}`, 10, () => ask(userId, async (client) => yandexSongs(await client.tracks(ids)), [])) : [];
}
/** Popular songs of a musician for the card. Somebody with a close but other name is not taken. */
export async function yandexArtistSongs(userId: string, name: string): Promise<YandexSong[]> {
  if (!(await yandexOn(userId))) return [];
  const wanted = artistKey(name);
  return keep(userId, `artist:${wanted}`, 60, () => ask(userId, async (client) => {
    const found = (await client.search(name.slice(0, 100), false, "artist"))?.artists?.results ?? [];
    const artist = found.find((row) => row.name && artistKey(row.name) === wanted);
    return artist?.id ? yandexSongs((await client.artistsTracks(artist.id, 0, 50))?.tracks) : [];
  }, []));
}
const lastOfWave = new Map<string, string>();
export async function yandexWave(userId: string): Promise<YandexSong[]> {
  return ask(userId, async (client) => {
    const out: YandexSong[] = [];
    for (let step = 0; step < 4 && out.length < 15; step += 1) {
      const rows = yandexSongs((await client.rotorStationTracks("user:onyourwave", true, lastOfWave.get(userId)))?.sequence?.map((row) => row.track));
      const fresh = rows.filter((row) => !out.some((one) => one.src === row.src));
      if (!fresh.length) break;
      out.push(...fresh);
      lastOfWave.set(userId, fresh.at(-1)!.src.slice("/api/yandex/".length));
    }
    return out;
  }, []);
}
export async function yandexCard(userId: string, id: string) {
  const song = await keep(userId, `card:${id}`, 240, () => ask(userId, async (client) => yandexSong((await client.tracks(id))[0]), null));
  return song ? { title: song.title, artist: song.artist, album: song.album ?? "", genre: "", cover: bigPicture(song.art ?? "") } : null;
}

/** The sound goes through, piece by piece, and is not written down anywhere. */
export async function giveYandex(request: Request, userId: string, id: string): Promise<Response> {
  const no = (status: number, message: string) => Response.json({ message }, { status, headers: { "cache-control": "no-store" } });
  const best = await keep<DownloadInfo | null>(userId, `file:${id}`, 30, () => ask(userId, async (client) => bestVariant(await client.tracksDownloadInfo(id)), null)).catch(() => null);
  if (!best) return no(404, "Песня сейчас недоступна");
  const range = request.headers.get("range");
  const asked = range && /^bytes=(?:\d{1,12}-\d{0,12}|-\d{1,12})$/.test(range) ? range : null;
  for (let step = 0; step < 2; step += 1) {
    let link: URL | null = null;
    try {
      if (step) best.directLink = undefined;
      link = yandexLink(best.directLinkExpired || !best.directLink ? await best.getDirectLink({ signal: request.signal }) : best.directLink);
      if (!link) return no(502, "Песня сейчас недоступна");
      // Only the wait for an answer is limited: a song is read as long as it plays.
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12_000);
      const answer = await openFile(link, { method: request.method === "HEAD" ? "HEAD" : "GET", headers: asked ? { range: asked } : {}, signal: AbortSignal.any([request.signal, stop.signal]) }).finally(() => clearTimeout(timer));
      if (answer.status !== 200 && answer.status !== 206 && answer.status !== 416) { await answer.body?.cancel(); console.warn("[music] online file", answer.status); continue; }
      const headers = new Headers({ "content-type": best.codec === "mp3" ? "audio/mpeg" : "audio/aac", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "accept-ranges": "bytes", "content-disposition": "inline" });
      for (const name of ["content-length", "content-range"]) { const value = answer.headers.get(name); if (value) headers.set(name, value); }
      return new Response(request.method === "HEAD" || answer.status === 416 ? null : answer.body, { status: answer.status, headers });
    } catch (error) { if (request.signal.aborted) return no(499, "Отменено"); console.warn("[music] online file", codeOf(error)); }
  }
  kept.delete(`${userId}|file:${id}`);
  return no(502, "Песня сейчас недоступна");
}
