import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { isListId, listName, listSongs, MAX_ITEMS, MAX_LISTS, type ListSong, type MusicList } from "./list-core";

const row = (input: unknown) => (input && typeof input === "object" ? (input as Record<string, unknown>) : {});
export const listIdOf = (input: unknown) => {
  const id = row(input).id;
  if (!isListId(id)) throw new Error("Плейлист не найден");
  return id;
};

async function all(userId: string): Promise<MusicList[]> {
  const sql = await getSql();
  return sql<MusicList>`
    select l.id::text as id, l.kind, l.name, count(i.id)::int as count,
      case when l.kind = 'liked' then '' when l.cover <> '' then l.cover else coalesce((array_agg(i.src order by i.id) filter (where i.id is not null))[1], '') end as art
    from music_lists l left join music_list_items i on i.list_id = l.id
    where l.user_id = ${userId} group by l.id order by (l.kind = 'liked') desc, l.updated_at desc
  `;
}

export const newListInput = (input: unknown) => {
  const name = listName(row(input).name);
  if (!name) throw new Error("Назовите плейлист");
  return { name, songs: listSongs(row(input).songs) };
};
export const changeInput = (input: unknown) => {
  const raw = row(input);
  const op = raw.op;
  if (op !== "rename" && op !== "delete" && op !== "add" && op !== "remove" && op !== "cover") throw new Error("Нечего изменить");
  const name = listName(raw.name);
  if (op === "rename" && !name) throw new Error("Назовите плейлист");
  return { id: listIdOf(input), op, name, songs: listSongs(raw.songs) };
};
export const likeInput = (input: unknown) => {
  const [song] = listSongs([row(input).song]);
  if (!song) throw new Error("Этот трек нельзя сохранить");
  return { song, on: row(input).on === true };
};
export const musicListsOf = createServerOnlyFn(async (userId: string): Promise<{ lists: MusicList[]; liked: string[] }> => {
  await assertActive(userId);
  const sql = await getSql();
  const [lists, liked] = await Promise.all([
    all(userId),
    sql<{ src: string }>`select i.src from music_list_items i join music_lists l on l.id = i.list_id where l.user_id = ${userId} and l.kind = 'liked'`,
  ]);
  return { lists, liked: liked.map((item) => item.src) };
});

export const musicLists = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(({ context }) => musicListsOf(context.userId));

export const listSongsOf = createServerOnlyFn(async (userId: string, data: string): Promise<ListSong[]> => {
  await assertActive(userId);
  const sql = await getSql();
  const [all, [list]] = await Promise.all([sql<ListSong>`
    select i.src, i.file, i.title, i.artist from music_list_items i join music_lists l on l.id = i.list_id
    where l.id = ${data}::uuid and l.user_id = ${userId}
    order by case when l.kind = 'liked' then -i.id else i.id end limit ${MAX_ITEMS}
  `, sql<{ kind: string; cover: string }>`select kind, cover from music_lists where id = ${data}::uuid and user_id = ${userId}`]);
  // While the catalogue is switched off its songs would only fall silent; their place in the playlist is kept.
  const songs = all.some((song) => song.src.startsWith("/api/yandex/")) && !(await (await import("./yandex.server")).yandexOn(userId)) ? all.filter((song) => !song.src.startsWith("/api/yandex/")) : all;
  // A chosen cover is worn by the whole playlist; the first song only helps those without one.
  if (list?.cover) return songs.map((song) => ({ ...song, art: list.cover }));
  const lead = list?.kind === "list" ? songs[0]?.src : undefined;
  return lead ? songs.map((song) => (song.src === lead ? song : { ...song, spare: lead })) : songs;
});

export const musicListSongs = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator(listIdOf).handler(({ context, data }) => listSongsOf(context.userId, data));

export const createListOf = createServerOnlyFn(async (userId: string, data: { name: string; songs: ListSong[] }): Promise<MusicList[]> => {
  await assertActive(userId);
  await withTransaction(async (sql) => {
    await sql`select 1 from "user" where id = ${userId} for update`;
    const [count] = await sql<{ n: number }>`select count(*)::int as n from music_lists where user_id = ${userId} and kind = 'list'`;
    if ((count?.n ?? 0) >= MAX_LISTS) throw new Error(`Можно создать до ${MAX_LISTS} плейлистов`);
    const [list] = await sql<{ id: string }>`insert into music_lists (user_id, name) values (${userId}, ${data.name}) returning id::text as id`;
    if (list) for (const song of data.songs) await sql`insert into music_list_items (list_id, src, file, title, artist) values (${list.id}::uuid, ${song.src}, ${song.file}, ${song.title}, ${song.artist}) on conflict do nothing`;
  });
  return all(userId);
});

export const createMusicList = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator(newListInput)
  .handler(({ context, data }) => createListOf(context.userId, data));

export const changeListOf = createServerOnlyFn(async (userId: string, data: ReturnType<typeof changeInput>): Promise<MusicList[]> => {
  await assertActive(userId);
  await withTransaction(async (sql) => {
    const [list] = await sql<{ kind: string }>`select kind from music_lists where id = ${data.id}::uuid and user_id = ${userId} for update`;
    if (!list) throw new Error("Плейлист не найден");
    if (data.op === "delete") { await sql`delete from music_lists where id = ${data.id}::uuid and kind = 'list'`; return; }
    if (data.op === "rename") { await sql`update music_lists set name = ${data.name}, updated_at = now() where id = ${data.id}::uuid and kind = 'list'`; return; }
    if (data.op === "cover") { await sql`update music_lists set cover = ${data.songs[0]?.src ?? ""}, updated_at = now() where id = ${data.id}::uuid and kind = 'list'`; return; }
    if (data.op === "remove") for (const song of data.songs) await sql`delete from music_list_items where list_id = ${data.id}::uuid and src = ${song.src}`;
    else {
      const [count] = await sql<{ n: number }>`select count(*)::int as n from music_list_items where list_id = ${data.id}::uuid`;
      for (const song of data.songs.slice(0, Math.max(0, MAX_ITEMS - (count?.n ?? 0)))) await sql`insert into music_list_items (list_id, src, file, title, artist) values (${data.id}::uuid, ${song.src}, ${song.file}, ${song.title}, ${song.artist}) on conflict do nothing`;
    }
    await sql`update music_lists set updated_at = now() where id = ${data.id}::uuid`;
  });
  return all(userId);
});

export const changeMusicList = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator(changeInput)
  .handler(({ context, data }) => changeListOf(context.userId, data));

export const likeOf = createServerOnlyFn(async (userId: string, data: ReturnType<typeof likeInput>): Promise<{ on: boolean }> => {
  await assertActive(userId);
  const sql = await getSql();
  const { song } = data;
  if (!data.on) {
    await sql`delete from music_list_items i using music_lists l where l.id = i.list_id and l.user_id = ${userId} and l.kind = 'liked' and i.src = ${song.src}`;
    return { on: false };
  }
  await sql`insert into music_lists (user_id, kind) values (${userId}, 'liked') on conflict (user_id) where kind = 'liked' do nothing`;
  await sql`
    insert into music_list_items (list_id, src, file, title, artist)
    select l.id, ${song.src}, ${song.file}, ${song.title}, ${song.artist} from music_lists l
    where l.user_id = ${userId} and l.kind = 'liked' and (select count(*) from music_list_items where list_id = l.id) < ${MAX_ITEMS}
    on conflict do nothing
  `;
  return { on: true };
});

export const likeTrack = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator(likeInput)
  .handler(({ context, data }) => likeOf(context.userId, data));
