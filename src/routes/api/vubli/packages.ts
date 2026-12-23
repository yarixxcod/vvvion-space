import { createFileRoute } from "@tanstack/react-router";
import { paymentAvailability } from "@/lib/pay/readiness.server";
import { readVubliRate } from "@/lib/pay/vubli-float.server";
import { packagesBody } from "@/lib/pay/vubli-rate";

export const Route = createFileRoute("/api/vubli/packages")({
  server: {
    handlers: {
      GET: async () => {
        const [rate, payment] = await Promise.all([readVubliRate(), paymentAvailability()]);
        return Response.json({ ...packagesBody(rate.perRubX1000, rate.version), rateUntil: rate.nextAt, payment }, { headers: { "cache-control": "no-store" } });
      },
    },
  },
});
