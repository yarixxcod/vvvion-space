import { createFileRoute } from "@tanstack/react-router";
import { StudioPage } from "@/components/yaronetic/studio-page";

export const Route = createFileRoute("/studio")({
  head: () => ({ meta: [{ title: "VVVion Video Studio" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: StudioPage,
});
