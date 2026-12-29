import { createFileRoute } from "@tanstack/react-router";
import { purchaseSku } from "@/lib/pay/shop.server";
import { json, requireUser } from "@/lib/pay/topup.server";
import { signedMirrorOrigin } from "@/lib/mirror-identity.server";
import { MAIN_HOST, MAIN_ORIGIN } from "@/lib/site-hosts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/api/shop/purchase")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const fetchSite = request.headers.get("sec-fetch-site");
        const origin = request.headers.get("origin");
        const url = new URL(request.url);
        const expected = signedMirrorOrigin() ?? (url.host === MAIN_HOST ? MAIN_ORIGIN : url.origin);
        if ((fetchSite && fetchSite !== "same-origin") || (origin && origin !== expected)) {
          return json(403, { code: "forbidden", message: "Недопустимый источник запроса" });
        }
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
          return json(415, { code: "bad_content_type", message: "Ожидался JSON" });
        }
        const user = await requireUser(request);
        if (typeof user !== "string") return json(user.status, user.body);
        let body: { sku?: unknown; idempotencyKey?: unknown; count?: unknown } = {};
        try {
          const parsed: unknown = await request.json();
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as typeof body;
        } catch {
          body = {};
        }
        const sku = typeof body.sku === "string" ? body.sku.trim() : "";
        const idem = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
        if (!sku || !UUID.test(idem)) return json(400, { code: "bad_sku", message: "Такого товара нет" });
        const result = await purchaseSku(user, sku, idem, body.count === undefined ? 1 : Number(body.count));
        return json(result.status, result.body);
      },
    },
  },
});
