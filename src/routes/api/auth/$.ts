import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { mirrorAuthRequest } from "@/lib/mirror-identity.server";

import { guardAuthRate } from "@/lib/security/request-rate.server";

/** The address registered at the sign-in broker, see `withLegacyCallback`. */
function currentCallback(request: Request) {
  if (request.method !== "GET" || !request.url.includes("/api/auth/oauth2/callback/")) return request;
  return new Request(request.url.replace("/api/auth/oauth2/callback/", "/api/auth/callback/"), request);
}

async function handleAuth(request: Request) {
  return (await guardAuthRate(request)) ?? auth.handler(currentCallback(mirrorAuthRequest(request)));
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => handleAuth(request),
      POST: ({ request }) => handleAuth(request),
    },
  },
});
