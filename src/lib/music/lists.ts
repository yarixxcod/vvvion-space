import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { isListId, listName, listSongs, MAX_ITEMS, MAX_LISTS, type ListSong, type MusicList } from "./list-core";

const row = (input: unknown) => (input && typeof input === "object" ? (input as Record<string, unknown>) : {});
const idOf = (input: unknown) => {
  const id = row(input).id;
  if (!isListId(id)) throw new Error("Плейлист не найден");
  return id;
};

async function all(userId: string): Promise<MusicList[]> {
  const sql = await getSql();
  return sql<MusicList>`
    select l.id::text as id, l.kind, l.name, count(i.id)::int as count
    from music_lists l left join music_list_items i on i.list_id = l.id
    where l.user_id = ${userId} group by l.id order by (l.kind = 'liked') desc, l.updated_at desc
  `;
}

export const musicLists = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ lists: MusicList[]; liked: string[] }> => {
  await assertActive(context.userId);
  const sql = await getSql();
  const [lists, liked] = await Promise.all([
    all(context.userId),
    sql<{ src: string }>`select i.src from music_list_items i join music_lists l on l.id = i.list_id where l.user_id = ${context.userId} and l.kind = 'liked'`,
  ]);
  return { lists, liked: liked.map((item) => item.src) };
});

export const musicListSongs = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator(idOf).handler(async ({ context, data }): Promise<ListSong[]> => {
  await assertActive(context.userId);
  const sql = await getSql();
  return sql<ListSong>`
    select i.src, i.file, i.title, i.artist from music_list_items i join music_lists l on l.id = i.list_id
    where l.id = ${data}::uuid and l.user_id = ${context.userId}
    order by case when l.kind = 'liked' then -i.id else i.id end limit ${MAX_ITEMS}
  `;
});

export const createMusicList = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const name = listName(row(input).name);
    if (!name) throw new Error("Назовите плейлист");
    return { name, songs: listSongs(row(input).songs) };
  })
  .handler(async ({ context, data }): Promise<MusicList[]> => {
    await assertActive(context.userId);
    await withTransaction(async (sql) => {
      await sql`select 1 from "user" where id = ${context.userId} for update`;
      const [count] = await sql<{ n: number }>`select count(*)::int as n from music_lists where user_id = ${context.userId} and kind = 'list'`;
      if ((count?.n ?? 0) >= MAX_LISTS) throw new Error(`Можно создать до ${MAX_LISTS} плейлистов`);
      const [list] = await sql<{ id: string }>`insert into music_lists (user_id, name) values (${context.userId}, ${data.name}) returning id::text as id`;
      if (list) for (const song of data.songs) await sql`insert into music_list_items (list_id, src, file, title, artist) values (${list.id}::uuid, ${song.src}, ${song.file}, ${song.title}, ${song.artist}) on conflict do nothing`;
    });
    return all(context.userId);
  });

export const changeMusicList = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = row(input);
    const op = raw.op;
    if (op !== "rename" && op !== "delete" && op !== "add" && op !== "remove") throw new Error("Нечего изменить");
    const name = listName(raw.name);
    if (op === "rename" && !name) throw new Error("Назовите плейлист");
    return { id: idOf(input), op, name, songs: listSongs(raw.songs) };
  })
  .handler(async ({ context, data }): Promise<MusicList[]> => {
    await assertActive(context.userId);
    await withTransaction(async (sql) => {
      const [list] = await sql<{ kind: string }>`select kind from music_lists where id = ${data.id}::uuid and user_id = ${context.userId} for update`;
      if (!list) throw new Error("Плейлист не найден");
      if (data.op === "delete") { await sql`delete from music_lists where id = ${data.id}::uuid and kind = 'list'`; return; }
      if (data.op === "rename") { await sql`update music_lists set name = ${data.name}, updated_at = now() where id = ${data.id}::uuid and kind = 'list'`; return; }
      if (data.op === "remove") for (const song of data.songs) await sql`delete from music_list_items where list_id = ${data.id}::uuid and src = ${song.src}`;
      else {
        const [count] = await sql<{ n: number }>`select count(*)::int as n from music_list_items where list_id = ${data.id}::uuid`;
        for (const song of data.songs.slice(0, Math.max(0, MAX_ITEMS - (count?.n ?? 0)))) await sql`insert into music_list_items (list_id, src, file, title, artist) values (${data.id}::uuid, ${song.src}, ${song.file}, ${song.title}, ${song.artist}) on conflict do nothing`;
      }
      await sql`update music_lists set updated_at = now() where id = ${data.id}::uuid`;
    });
    return all(context.userId);
  });

export const likeTrack = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const [song] = listSongs([row(input).song]);
    if (!song) throw new Error("Этот трек нельзя сохранить");
    return { song, on: row(input).on === true };
  })
  .handler(async ({ context, data }): Promise<{ on: boolean }> => {
    await assertActive(context.userId);
    const sql = await getSql();
    const { song } = data;
    if (!data.on) {
      await sql`delete from music_list_items i using music_lists l where l.id = i.list_id and l.user_id = ${context.userId} and l.kind = 'liked' and i.src = ${song.src}`;
      return { on: false };
    }
    await sql`insert into music_lists (user_id, kind) values (${context.userId}, 'liked') on conflict (user_id) where kind = 'liked' do nothing`;
    await sql`
      insert into music_list_items (list_id, src, file, title, artist)
      select l.id, ${song.src}, ${song.file}, ${song.title}, ${song.artist} from music_lists l
      where l.user_id = ${context.userId} and l.kind = 'liked' and (select count(*) from music_list_items where list_id = l.id) < ${MAX_ITEMS}
      on conflict do nothing
    `;
    return { on: true };
  });
