import { createFileRoute } from "@tanstack/react-router";
import { readVubliRate } from "@/lib/pay/vubli-float.server";
import { minRubForVub, quote, TopupError } from "@/lib/pay/vubli-rate";

export const Route = createFileRoute("/api/vubli/quote")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const rubRaw = url.searchParams.get("rub");
        const needRaw = url.searchParams.get("needVub");
        try {
          const rate = await readVubliRate();
          const rub = rubRaw !== null ? Number(rubRaw) : minRubForVub(Number(needRaw), rate.perRubX1000);
          return Response.json(quote(rub, rate.perRubX1000, rate.version), { headers: { "cache-control": "no-store" } });
        } catch (err) {
          const code = err instanceof TopupError ? err.code : "amount_out_of_range";
          return Response.json({ code }, { status: 400, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
