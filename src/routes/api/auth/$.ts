import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { mirrorAuthRequest } from "@/lib/mirror-identity.server";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => auth.handler(mirrorAuthRequest(request)),
      POST: ({ request }) => auth.handler(mirrorAuthRequest(request)),
    },
  },
});
