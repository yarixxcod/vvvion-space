import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { bytesResponse } from "@/lib/http/byte-range";

export const Route = createFileRoute("/api/avatar/$userId")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const id = params.userId;
        if (!id || id.length > 128 || /[^\w-]/.test(id)) return new Response(null, { status: 404 });
        const query = new URL(request.url).searchParams;
        const sql = await getSql();
        if (query.get("play") === "1") {
          const [moving] = await sql<{ motion: string | null }>`select motion from profile_avatars where user_id = ${id} limit 1`;
          if (!moving?.motion) return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=60" } });
          return bytesResponse(request, new Uint8Array(Buffer.from(moving.motion, "base64")), new Headers({ "content-type": "video/mp4", "x-content-type-options": "nosniff", "cache-control": "public, max-age=604800, s-maxage=86400" }));
        }
        const rows = await sql<{ mime: string; data: string }>`
          select mime, data from profile_avatars where user_id = ${id} limit 1
        `;
        const row = rows[0];
        if (!row?.data) return new Response(null, { status: 404 });
        const bytes = Buffer.from(row.data, "base64");
        // saveAvatar() builds `/api/avatar/<id>?v=<timestamp>`, so a URL WITH ?v= never changes
        // content: let browsers (7 days) and a shared cache (1 day) keep it instead of re-reading
        // the photo (up to 140 KB) from Neon every minute. Not "forever": a deleted photo
        // must stop being served within a day. Bare URLs keep the old short cache.
        const versioned = /^\d{6,}$/.test(query.get("v") ?? "");
        return new Response(bytes, {
          headers: {
            "content-type": row.mime === "image/jpeg" ? "image/jpeg" : "application/octet-stream",
            "cache-control": versioned
              ? "public, max-age=604800, s-maxage=86400, immutable"
              : "public, max-age=60, s-maxage=60",
          },
        });
      },
    },
  },
});
