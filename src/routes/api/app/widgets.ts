import { createFileRoute } from "@tanstack/react-router";
import { readWidgetSnapshot } from "@/lib/social/widgets.server";
import { json, requireUser } from "@/lib/pay/topup.server";
import { widgetPayload } from "@/lib/social/widgets";

export const Route = createFileRoute("/api/app/widgets")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const user = await requireUser(request);
        if (typeof user !== "string") return json(user.status, user.body);
        const { balance, cities } = await readWidgetSnapshot(user);
        return json(200, widgetPayload(balance, cities.map((row) => row.city)));
      },
    },
  },
});
