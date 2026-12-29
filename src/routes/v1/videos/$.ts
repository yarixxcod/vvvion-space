import { createFileRoute } from "@tanstack/react-router";
import { v1Videos, videoPreflight } from "@/lib/api/videos.server";

const handle = ({ request, params }: { request: Request; params: { _splat?: string } }) => v1Videos(request, params._splat ?? "");

/** generations, edits, extensions, storyboards, models, presets, {id}, {id}/content, {id}/thumbnail, {id}/remix. */
export const Route = createFileRoute("/v1/videos/$")({
  server: { handlers: { GET: handle, POST: handle, DELETE: handle, OPTIONS: () => videoPreflight() } },
});
