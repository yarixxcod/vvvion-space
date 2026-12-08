import { createHash } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { readMobileBookCover } from "@/lib/mobile/community.server";
import { mobileGet } from "@/lib/mobile/http.server";

function cover(request: Request, id: string) {
  return mobileGet(request, "personal", async () => {
    const { bytes, mime } = await readMobileBookCover(id);
    const etag = '"' + createHash("sha256").update(bytes).digest("base64url") + '"';
    const headers = { "content-type": mime, "x-content-type-options": "nosniff", etag };
    const supplied = request.headers.get("if-none-match") || "";
    if (supplied.split(",").some(value => value.trim() === "*" || value.trim().replace(/^W\//, "") === etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(request.method === "HEAD" ? null : bytes, { headers });
  });
}

export const Route = createFileRoute("/api/mobile/v1/play/books/$id/cover")({
  server: { handlers: {
    GET: ({ request, params }) => cover(request, params.id),
    HEAD: ({ request, params }) => cover(request, params.id),
  } },
});
