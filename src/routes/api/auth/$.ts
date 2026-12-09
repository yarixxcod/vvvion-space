import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { mirrorAuthRequest } from "@/lib/mirror-identity.server";

import { guardAuthRate } from "@/lib/security/request-rate.server";

async function handleAuth(request: Request) {
  return (await guardAuthRate(request)) ?? auth.handler(mirrorAuthRequest(request));
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => handleAuth(request),
      POST: ({ request }) => handleAuth(request),
    },
  },
});
