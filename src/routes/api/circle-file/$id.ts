import { createFileRoute } from "@tanstack/react-router";
import { readCircleFile } from "@/lib/social/circle-files";

const read = async (request: Request, id: string) => {
  if (new URL(request.url).searchParams.get("small") !== "1") return readCircleFile(request, id);
  return (await import("@/lib/social/file-small.server")).readCircleSmall(request, id);
};

export const Route = createFileRoute("/api/circle-file/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => read(request, params.id),
      HEAD: ({ request, params }) => read(request, params.id),
    },
  },
});
