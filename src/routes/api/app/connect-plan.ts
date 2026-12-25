import { createFileRoute } from "@tanstack/react-router";
import { json, requireUser } from "@/lib/pay/topup.server";
import { readShowcase } from "@/lib/social/vpn";

/** The desktop program takes the VPN plan of the account from here. The address and the fields are part of its contract. */
export const Route = createFileRoute("/api/app/connect-plan")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const user = await requireUser(request);
        if (typeof user !== "string") return json(user.status, user.body);
        const { token, active, blocked, until, uploadBytes, downloadBytes, trafficBytes } = await readShowcase(user);
        return json(200, { token, active, blocked, until, uploadBytes, downloadBytes, trafficBytes });
      },
    },
  },
});
