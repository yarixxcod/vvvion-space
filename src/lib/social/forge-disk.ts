import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";
import { DISK_ID } from "@/lib/social/disk-path";

function validate(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("Invalid request");
  const {op,id,version,body,offset} = value as Record<string,unknown>;
  if (op === "list") return {op,offset:typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0 ? offset : 0} as const;
  if (typeof id !== "string" || (id !== "" && !DISK_ID.test(id))) throw new Error("Invalid id");
  if (op === "open" && id) return {op,id} as const;
  if (op === "copy" && id) return {op,id} as const;
  if (op === "drop" && id) return {op,id} as const;
  if (op !== "save" || typeof version !== "string" || (id && !/^[a-f0-9]{32}$/.test(version)) ||
      typeof body !== "string" || body.length > 420000) throw new Error("Invalid project");
  return {op,id,version,body} as const;
}

export const getForgeAccess = createServerFn({method:"GET"})
  .middleware([authMiddleware])
  .handler(async ({context}) => {
    setResponseHeader("Cache-Control", "private, no-store");
    try {
      await assertActive(context.userId);
    } catch (error) {
      if (error instanceof Error && ["Аккаунт заблокирован", "Аккаунт временно ограничен"].includes(error.message)) return "blocked" as const;
      throw error;
    }
    return await isPremium(context.userId) ? "allowed" as const : "premium" as const;
  });

export const forgeDisk = createServerFn({method:"POST"})
  .middleware([authMiddleware])
  .validator(validate)
  .handler(async ({context,data}) => {
    const user = context.userId;
    await assertActive(user);
    const store = await import("@/lib/social/forge-store.server");
    // Without Premium a person still sees and may delete what belongs to them.
    if (data.op === "list") return {op:"list",...await store.listForge(user, data.offset)} as const;
    if (data.op === "drop") {
      const {stopForgeRuns} = await import("@/lib/social/forge-runs.server");
      await stopForgeRuns(user, data.id);
      if (!await store.dropForge(user, data.id)) throw new Error("Проект не найден");
      return {op:"dropped"} as const;
    }
    if (!await isPremium(user)) throw new Error("VVVion Premium");
    if (data.op === "open") {
      const row = await store.openForge(user, data.id);
      if (!row) throw new Error("Missing project");
      return {op:"open",...row} as const;
    }
    if (data.op === "copy") {
      const row = await store.openForge(user, data.id);
      if (!row) throw new Error("Проект не найден");
      const book = store.readForgeBook(row.body);
      return await store.saveForge(user, {id:"",version:"",body:JSON.stringify({...book,name:`${book.name.slice(0,44)} (2)`})});
    }
    return await store.saveForge(user, {id:data.id,version:data.version,body:JSON.stringify(store.readForgeBook(data.body))});
  });
