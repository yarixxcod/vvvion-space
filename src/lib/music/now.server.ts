import { getSql } from "@/lib/db";
import { catalogRows } from "./catalog.server";
import { countListen, HEARD_MS } from "./charts.server";
import { splitArtists } from "./artists";
import { likedArtists, tracksOf } from "./library.server";
import type { LibraryTrack } from "./library-core";
import type { ListSong } from "./list-core";
import { ASK_MS, nowAsk, nowInput, placeNow, QUIET_MS, taken, WATCH_MS, wavePick, type NowAsk, type NowState, type WaveTaste } from "./now-core";
import { artistKey } from "./wiki";

const WAVE = 20;

export type NowAnswer = { taken: string | null; need: boolean; /** Another device follows this one: it reports more often. */ watched?: boolean; /** What was pressed there. */ ask?: NowAsk | null };
/** A report of a player. "taken": the music plays on another device now. "need": the queue has to be sent whole. */
export async function tellNow(userId: string, raw: unknown): Promise<NowAnswer> {
  const input = nowInput(raw);
  const sql = await getSql();
  const [now] = await sql<{ device: string; name: string; playing: boolean; age: number; mark: string; at_index: number; at: number; watched: boolean; ask: NowAsk | null }>`
    select device, name, playing, mark, at_index, at_ms::float8 as at, coalesce(watched_at > now() - ${WATCH_MS}::int * interval '1 millisecond', false) as watched,
      case when asked_at > now() - ${ASK_MS}::int * interval '1 millisecond' then ask end as ask, (extract(epoch from now() - changed_at) * 1000)::float8 as age from music_now where user_id = ${userId}`;
  if (now && taken(now, input)) return { taken: now.name, need: false };
  if (!input.items && now?.mark !== input.mark) return { taken: null, need: true };
  const items = input.items ? JSON.stringify(input.items) : null;
  await sql`insert into music_now (user_id, device, name, playing, wave, at_index, at_ms, length_ms, mark, items)
    values (${userId}, ${input.device}, ${input.name}, ${input.playing}, ${input.wave}, ${input.index}, ${input.at}, ${input.length}, ${input.mark}, coalesce(${items}::jsonb, '[]'::jsonb))
    on conflict (user_id) do update set device = excluded.device, name = excluded.name, playing = excluded.playing, wave = excluded.wave, at_index = excluded.at_index, at_ms = excluded.at_ms,
      length_ms = excluded.length_ms, mark = excluded.mark, ask = null, items = coalesce(${items}::jsonb, music_now.items), changed_at = now()`;
  if (input.playing && (!now || now.mark !== input.mark || now.at_index !== input.index || !now.playing)) {
    await sql`insert into music_plays (user_id, src, file, title, artist)
      select ${userId}, song->>'src', song->>'file', coalesce(song->>'title', ''), coalesce(song->>'artist', '') from (select items->at_index as song from music_now where user_id = ${userId}) one
      where song->>'src' like '/api/%' and song->>'src' not like '/api/podcast/%'
      on conflict (user_id, src) do update set times = music_plays.times + case when music_plays.last_at < now() - interval '1 minute' then 1 else 0 end, last_at = now(),
        title = case when excluded.title = '' then music_plays.title else excluded.title end, artist = case when excluded.artist = '' then music_plays.artist else excluded.artist end`;
  }
  // Half a minute has really been heard: the place moved with the clock, not by a jump over the song.
  const heard = Math.min(HEARD_MS, input.length ? input.length / 2 : HEARD_MS);
  if (now?.mark === input.mark && now.at_index === input.index && now.at < heard && input.at >= heard && input.at - now.at <= now.age + 6_000) {
    const [song] = await sql<{ src: string | null }>`select items->at_index->>'src' as src from music_now where user_id = ${userId}`;
    if (song?.src) await countListen(userId, song.src).catch(() => undefined);
  }
  const same = now?.device === input.device;
  return { taken: null, need: false, watched: same && now.watched, ask: same ? now.ask : null };
}

/** Pressed on a device that only follows: the one that plays takes it with its next report. */
export async function askNow(userId: string, raw: unknown): Promise<{ ok: boolean }> {
  const ask = nowAsk(raw);
  const sql = await getSql();
  const rows = await sql`update music_now set ask = ${JSON.stringify(ask)}::jsonb, asked_at = now(), watched_at = now() where user_id = ${userId} and playing and changed_at > now() - ${QUIET_MS}::int * interval '1 millisecond' returning user_id`;
  return { ok: rows.length > 0 };
}

/** "by": the device that looks; "mark": the queue it has already, which then is not sent again. */
export async function nowOf(userId: string, look: { by?: string; mark?: string } = {}): Promise<(NowState & { /** The queue is the one the asker has. */ same?: boolean }) | null> {
  const sql = await getSql();
  if (look.by) await sql`update music_now set watched_at = now() where user_id = ${userId} and device <> ${look.by} and playing`;
  const [row] = await sql<{ device: string; name: string; playing: boolean; wave: boolean; at_index: number; at: string; length: string; mark: string; items: ListSong[]; n: number; stamp: string; age: number }>`
    select device, name, playing, wave, at_index, at_ms::text as at, length_ms::text as length, mark, case when mark = ${look.mark ?? ""} and mark <> '' then '[]'::jsonb else items end as items, jsonb_array_length(items) as n, (extract(epoch from changed_at) * 1000)::bigint::text as stamp,
      (extract(epoch from now() - changed_at) * 1000)::float8 as age from music_now where user_id = ${userId} and changed_at > now() - interval '30 days'`;
  if (!row || !Array.isArray(row.items) || !row.n) return null;
  const { device, name, playing, wave, mark, items, stamp, age } = row;
  const length = Number(row.length);
  return { device, name, wave, mark, items, stamp, length, playing: playing && age < QUIET_MS, index: Math.min(row.at_index, row.n - 1), ...(items.length ? {} : { same: true }), at: Math.round(placeNow({ at: Number(row.at), length, playing, age })) };
}

/** The player was closed on the device that held it. */
export async function dropNow(userId: string, device: unknown) {
  const sql = await getSql();
  if (typeof device === "string") await sql`delete from music_now where user_id = ${userId} and device = ${device}`;
  return { ok: true };
}

export async function recentSongs(userId: string): Promise<ListSong[]> {
  const sql = await getSql();
  const online = await (await import("./yandex.server")).yandexOn(userId);
  return sql<ListSong>`select src, file, title, artist from music_plays where user_id = ${userId} and (${online} or src not like '/api/yandex/%') order by last_at desc limit 24`;
}

/** Everything the person may hear, and what of it is dear or has just been heard. */
export async function tasteOf(userId: string): Promise<{ tracks: LibraryTrack[]; taste: WaveTaste }> {
  const sql = await getSql();
  const [mine, ours, liked, hearts, heard, now] = await Promise.all([
    tracksOf(userId), catalogRows(),
    sql<{ src: string; artist: string }>`select i.src, i.artist from music_list_items i join music_lists l on l.id = i.list_id where l.user_id = ${userId} and l.kind = 'liked'`,
    likedArtists(userId),
    sql<{ src: string; artist: string; times: number; late: boolean }>`select src, artist, times, last_at > now() - interval '18 hours' as late from music_plays where user_id = ${userId} order by last_at desc limit 400`,
    nowOf(userId),
  ]);
  const singers = (rows: readonly { artist: string }[]) => rows.flatMap((row) => splitArtists(row.artist).map(artistKey));
  return { tracks: [...mine, ...ours], taste: {
    liked: new Set(liked.map((row) => row.src)),
    dear: new Set([...hearts, ...singers(liked), ...singers(heard.filter((row) => row.times > 2))]),
    fresh: new Set([...heard.filter((row) => row.late).map((row) => row.src), ...(now?.items ?? []).map((row) => row.src)]),
  } };
}
/** One wave of uploaded songs and those of the connected catalogue, by what is dear here. */
export async function waveSongs(userId: string): Promise<ListSong[]> {
  const { merged, onlineWave, plainSong } = await import("./catalogs.server");
  const { tracks, taste } = await tasteOf(userId);
  const online = await onlineWave(userId, taste.fresh, WAVE).catch(() => []);
  const own = wavePick(tracks, taste, online.length ? Math.min(5, Math.ceil(tracks.length / 4)) : WAVE).map(plainSong);
  if (!online.length) return own;
  // An uploaded song after every three: both are heard, and neither hides the other.
  const more = merged(own, online).slice(own.length), out: ListSong[] = [];
  for (const [at, song] of more.entries()) { out.push(song); if (at % 3 === 2 && own.length) out.push(own.shift()!); }
  return [...out, ...own].slice(0, WAVE);
}
