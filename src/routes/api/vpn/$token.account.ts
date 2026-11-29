import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/vpn/$token/account")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const { renderVpnAccount } = await import("@/lib/social/vpn");
        return renderVpnAccount(params.token, request);
      },
    },
  },
});
