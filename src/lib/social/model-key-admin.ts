import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin } from "@/lib/social/access";
import { getSql } from "@/lib/db";

export type ModelKeyRef =
  | { kind: "catalog"; name: string; providerId: string | null }
  | { kind: "image" | "tts"; name: string };

function modelKeyRef(value: unknown): ModelKeyRef {
  if (!value || typeof value !== "object") throw new Error("Модель не найдена");
  const { kind, name, providerId } = value as Record<string, unknown>;
  if (typeof name !== "string" || !/^[\w./:-]{1,80}$/.test(name))
    throw new Error("Модель не найдена");
  if (kind === "image" || kind === "tts") return { kind, name };
  if (
    kind === "catalog" &&
    (providerId === null || (typeof providerId === "string" && /^[\w-]{1,100}$/.test(providerId)))
  )
    return { kind, name, providerId };
  throw new Error("Провайдер не найден");
}

/** Deliberate one-key reveal, separate from catalog/list responses. */
export const revealModelKey = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(modelKeyRef)
  .handler(async ({ context, data }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    await assertAdmin(context.userId);
    const sql = await getSql();
    let rows: { api_key: string | null }[];
    if (data.kind === "catalog") {
      rows =
        data.providerId === null
          ? await sql<{ api_key: string | null }>`
            select c.api_key from catalog_models c where c.name = ${data.name}
            and not exists (select 1 from catalog_providers p where p.model_name = c.name)
          `
          : await sql<{ api_key: string | null }>`
            select api_key from catalog_providers
            where model_name = ${data.name} and provider_id = ${data.providerId}
            limit 1
          `;
    } else if (data.kind === "image") {
      rows = await sql<{
        api_key: string | null;
      }>`select api_key from image_models where name = ${data.name}`;
    } else {
      rows = await sql<{
        api_key: string | null;
      }>`select api_key from tts_models where name = ${data.name}`;
    }
    return { apiKey: rows[0]?.api_key?.trim() || null };
  });
