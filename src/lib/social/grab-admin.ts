import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";
import { cookieFile } from "./grab-cookies";
import { CLIP_NAMES, type ClipHost } from "./grab-url";

export type GrabAccess = { sites: { site: ClipHost; forAll: boolean; at: string }[] };
const siteOf = (value: unknown): ClipHost => { if (typeof value === "string" && Object.hasOwn(CLIP_NAMES, value)) return value as ClipHost; throw new Error("Выберите сеть"); };
async function state(): Promise<GrabAccess> {
  const sql = await getSql();
  const rows = await sql<{ site: ClipHost; for_all: boolean; at: string }>`select site, for_all, updated_at::text as at from grab_access order by site`;
  return { sites: rows.map((row) => ({ site: row.site, forAll: row.for_all, at: row.at })) };
}
export const readGrabAccess = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }) => { await assertAdmin(context.userId); return state(); });
export const saveGrabAccess = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((value: unknown) => { const data = (value ?? {}) as Record<string, unknown>; return { site: siteOf(data.site), cookies: typeof data.cookies === "string" ? data.cookies.slice(0, 2_000_000) : null, forAll: data.forAll === true, drop: data.drop === true }; })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    if (data.drop) await sql`delete from grab_access where site = ${data.site}`;
    else if (data.cookies === null) await sql`update grab_access set for_all = ${data.forAll} where site = ${data.site}`;
    else {
      const file = cookieFile(data.cookies, data.site);
      if (!file) throw new Error(`В файле нет входа в ${CLIP_NAMES[data.site]}. Нужен cookies.txt в формате Netscape`);
      const { lockSecret } = await import("@/lib/seal/secrets"), kept = lockSecret(file);
      if (kept === file) throw new Error("На сервере нет ключа шифрования. Сначала обновите сервер командой обновления");
      await sql`insert into grab_access (site, cookies, for_all, added_by) values (${data.site}, ${kept}, ${data.forAll}, ${context.userId})
        on conflict (site) do update set cookies = excluded.cookies, for_all = excluded.for_all, added_by = excluded.added_by, updated_at = now()`;
    }
    return state();
  });
