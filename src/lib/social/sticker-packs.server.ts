import { randomBytes } from "node:crypto";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { ownStickerCode, stickerUrl } from "@/lib/stickers";
import { imageMime, MAX_PACK_STICKERS, MAX_PACKS, MAX_STICKER_BYTES, packTitle, type StickerPackView } from "./sticker-packs-core";

const newId = () => randomBytes(12).toString("hex");
const ID = /^[0-9a-f]{24}$/;
const idOf = (value: unknown) => {
  if (typeof value !== "string" || !ID.test(value)) throw new Error("Набор не найден");
  return value;
};

async function view(where: "mine" | "one", key: string, viewer: string): Promise<StickerPackView[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; title: string; mine: boolean; added: boolean; author: string; items: string[] | null }>`
    select p.id, p.title, p.user_id = ${viewer} as mine, coalesce(u.name, 'Участник') as author,
      exists (select 1 from sticker_installs i where i.pack_id = p.id and i.user_id = ${viewer}) as added,
      (select array_agg(s.id order by s.created_at, s.id) from sticker_items s where s.pack_id = p.id) as items
    from sticker_packs p left join "user" u on u.id = p.user_id
    where case when ${where} = 'one' then p.id = ${key}
      else p.user_id = ${key} or exists (select 1 from sticker_installs i where i.pack_id = p.id and i.user_id = ${key}) end
    order by (p.user_id = ${viewer}) desc, p.updated_at desc limit ${MAX_PACKS * 2}
  `;
  return rows.map((row) => ({
    id: row.id, title: row.title, mine: row.mine, added: row.added, author: row.author,
    items: (row.items ?? []).map((id) => { const code = ownStickerCode(id); return { id, code, url: stickerUrl(code) }; }),
  }));
}

export async function packsOf(userId: string) {
  await assertActive(userId);
  return view("mine", userId, userId);
}

/** The pack a sticker in a message came from. */
export async function packOfSticker(userId: string, stickerId: unknown): Promise<StickerPackView> {
  await assertActive(userId);
  const sql = await getSql();
  const [row] = await sql<{ pack_id: string }>`select pack_id from sticker_items where id = ${idOf(stickerId)}`;
  const pack = row ? (await view("one", row.pack_id, userId))[0] : undefined;
  if (!pack) throw new Error("Набор удалён автором");
  return pack;
}

export async function makePack(userId: string, title: unknown): Promise<StickerPackView> {
  await assertActive(userId);
  const name = packTitle(title);
  if (!name) throw new Error("Назовите набор");
  const id = newId();
  await withTransaction(async (sql) => {
    await sql`select 1 from "user" where id = ${userId} for update`;
    const [count] = await sql<{ n: number }>`select count(*)::int as n from sticker_packs where user_id = ${userId}`;
    if ((count?.n ?? 0) >= MAX_PACKS) throw new Error(`Можно создать до ${MAX_PACKS} наборов`);
    await sql`insert into sticker_packs (id, user_id, title) values (${id}, ${userId}, ${name})`;
  });
  return (await view("one", id, userId))[0]!;
}

export async function changePack(userId: string, input: { op: "rename" | "delete" | "drop-sticker" | "add" | "remove"; id: unknown; title?: unknown; stickerId?: unknown }) {
  await assertActive(userId);
  const id = idOf(input.id);
  const sql = await getSql();
  if (input.op === "add") {
    const [pack] = await sql<{ mine: boolean }>`select user_id = ${userId} as mine from sticker_packs where id = ${id}`;
    if (!pack) throw new Error("Набор удалён автором");
    if (!pack.mine) await sql`insert into sticker_installs (user_id, pack_id) values (${userId}, ${id}) on conflict do nothing`;
  } else if (input.op === "remove") await sql`delete from sticker_installs where user_id = ${userId} and pack_id = ${id}`;
  else if (input.op === "delete") await sql`delete from sticker_packs where id = ${id} and user_id = ${userId}`;
  else if (input.op === "drop-sticker") await sql`delete from sticker_items s using sticker_packs p where s.id = ${idOf(input.stickerId)} and s.pack_id = ${id} and p.id = s.pack_id and p.user_id = ${userId}`;
  else {
    const name = packTitle(input.title);
    if (!name) throw new Error("Назовите набор");
    await sql`update sticker_packs set title = ${name}, updated_at = now() where id = ${id} and user_id = ${userId}`;
  }
  return view("mine", userId, userId);
}

export async function putSticker(userId: string, packId: unknown, bytes: Uint8Array): Promise<StickerPackView> {
  await assertActive(userId);
  const id = idOf(packId);
  if (!bytes.length || bytes.length > MAX_STICKER_BYTES) throw new Error("Стикер больше 512 КБ");
  const mime = imageMime(bytes);
  if (!mime) throw new Error("Подходят картинки PNG и WebP");
  await withTransaction(async (sql) => {
    const [pack] = await sql`select 1 from sticker_packs where id = ${id} and user_id = ${userId} for update`;
    if (!pack) throw new Error("Набор не найден");
    const [count] = await sql<{ n: number }>`select count(*)::int as n from sticker_items where pack_id = ${id}`;
    if ((count?.n ?? 0) >= MAX_PACK_STICKERS) throw new Error(`В наборе до ${MAX_PACK_STICKERS} стикеров`);
    await sql`insert into sticker_items (id, pack_id, mime, size, data) values (${newId()}, ${id}, ${mime}, ${bytes.length}, ${Buffer.from(bytes).toString("base64")})`;
    await sql`update sticker_packs set updated_at = now() where id = ${id}`;
  });
  return (await view("one", id, userId))[0]!;
}

/** Reads a body that must stay small, without trusting its declared length. */
export async function smallBody(request: Request, limit: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get("content-length")) > limit) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Uint8Array(Buffer.concat(parts));
      size += value.byteLength;
      if (size > limit) return null;
      parts.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
}

export async function stickerPicture(id: string): Promise<Response> {
  const lost = () => new Response(null, { status: 404, headers: { "cache-control": "public, max-age=60" } });
  if (!ID.test(id)) return lost();
  const sql = await getSql();
  const [row] = await sql<{ mime: string; data: string }>`select mime, data from sticker_items where id = ${id}`;
  if (!row) return lost();
  return new Response(new Uint8Array(Buffer.from(row.data, "base64")), {
    headers: { "content-type": row.mime, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" },
  });
}
