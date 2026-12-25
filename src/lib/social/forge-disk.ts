import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { isPremium, PREMIUM_DISK } from "@/lib/social/premium";
import { DISK_BASE, newId } from "@/lib/social/disk";
import { DISK_ID } from "@/lib/social/disk-path";
import { forgeArtifact, readForgeFiles } from "@/lib/forge-project";

const mime = "application/vnd.vvvion.forge+json";

function validate(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("Invalid request");
  const {op,id,version,body,offset} = value as Record<string,unknown>;
  if (op === "list") return {op,offset:typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0 ? offset : 0} as const;
  if (typeof id !== "string" || (id !== "" && !DISK_ID.test(id))) throw new Error("Invalid id");
  if (op === "open" && id) return {op,id} as const;
  if (op !== "save" || typeof version !== "string" || (id && !/^[a-f0-9]{32}$/.test(version)) ||
      typeof body !== "string" || body.length > 420000) throw new Error("Invalid project");
  return {op,id,version,body:serialize(body)} as const;
}

function serialize(body: string) {
  const raw = JSON.parse(body);
  const files = readForgeFiles(raw?.files);
  if (!files || typeof raw.name !== "string" || !Array.isArray(raw.history)) throw new Error("Invalid project");
  const name = raw.name.replace(/[^\p{L}\p{N} ._()-]/gu,"").trim().slice(0,50) || "Forge";
  const history = raw.history.slice(-20).map((item: {task:string;summary:string}) => {
    if (typeof item?.task !== "string" || typeof item.summary !== "string") throw new Error("Invalid history");
    return {task:item.task.slice(0,2000),summary:item.summary.slice(0,2000)};
  });
  return JSON.stringify({version:1,name,files,history});
}

/** Every project is also an artifact: a new version for each answer of the model, edits by hand refresh the last one. */
async function shelve(user: string, id: string, body: string) {
  try {
    const project = JSON.parse(body) as {name:string;files:{path:string;content:string}[];history:{task:string;summary:string}[]};
    const made = forgeArtifact(project.files);
    if (!made?.code.trim()) return;
    const [{keepArtifact},{createHash}] = await Promise.all([import("@/lib/social/kept-artifacts.server"),import("node:crypto")]);
    const turn = project.history.at(-1);
    const version = createHash("sha256").update(JSON.stringify([project.history.length,turn ?? null])).digest("hex").slice(0,24);
    await keepArtifact(user,{key:`forge:${id}`,title:project.name,kind:made.kind,lang:made.lang,chatId:"",auto:true,append:true,rename:true,
      versions:[{messageId:version,at:Date.now(),code:made.code}]});
  } catch (error) { console.error("[artifacts]", error instanceof Error ? error.message : "error"); }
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
    await assertActive(context.userId);
    if (!await isPremium(user)) throw new Error("VVVion Premium");
    const sql = await getSql();
    if (data.op === "list") {
      const rows = await sql<{id:string;name:string;bytes:number;date:string}>`
        select id,name,bytes,created_at::text as date from disk_files
        where user_id=${user} and mime=${mime} and kind='file'
        order by created_at desc,id limit 31 offset ${data.offset}`;
      return {op:"list",rows:rows.slice(0,30),more:rows.length>30} as const;
    }
    if (data.op === "open") {
      const [row] = await sql<{data:string;version:string}>`
        select data,md5(data) as version from disk_files
        where user_id=${user} and id=${data.id} and mime=${mime} and kind='file'
          and bytes <= 720000 and length(data) <= 960000`;
      if (!row) throw new Error("Missing project");
      return {op:"open",body:serialize(Buffer.from(row.data,"base64").toString("utf8")),version:row.version} as const;
    }
    const encoded = Buffer.from(data.body);
    const bytes = encoded.byteLength;
    const source = encoded.toString("base64");
    const filename = JSON.parse(data.body).name + ".forge.json";
    const result = await withTransaction(async tx => {
      await tx`insert into disk_accounts(user_id,bonus_bytes) values(${user},0) on conflict do nothing`;
      const [account] = await tx<{bonus_bytes:number}>`select bonus_bytes from disk_accounts where user_id=${user} for update`;
      const [usage] = await tx<{used:string}>`select coalesce(sum(bytes),0)::text as used from disk_files where user_id=${user} and id<>${data.id}`;
      if (Number(usage.used)+bytes > DISK_BASE+PREMIUM_DISK+Number(account.bonus_bytes)) return {op:"full"} as const;
      const [row] = data.id
        ? await tx<{id:string;version:string}>`
          update disk_files set data=${source},bytes=${bytes},name=${filename},created_at=now()
          where user_id=${user} and id=${data.id} and mime=${mime} and kind='file' and md5(data)=${data.version}
          returning id,md5(data) as version`
        : await tx<{id:string;version:string}>`
          insert into disk_files(id,user_id,name,mime,bytes,kind,data)
          values(${newId()},${user},${filename},${mime},${bytes},'file',${source})
          returning id,md5(data) as version`;
      return row ? {op:"saved",id:row.id,version:row.version} as const : {op:"conflict"} as const;
    });
    if (result.op === "saved") await shelve(user, result.id, data.body);
    return result;
  });
