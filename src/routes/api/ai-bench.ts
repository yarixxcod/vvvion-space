import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai-bench")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { readAiBench } = await import("@/lib/ai/bench.server");
          const catalog = await readAiBench();
          return Response.json(catalog, {
            headers: { "Cache-Control": catalog.source.stale ? "public, max-age=20" : "public, max-age=60, stale-while-revalidate=120" },
          });
        } catch {
          return Response.json({ error: "Model catalog unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
