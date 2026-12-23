import { createFileRoute } from "@tanstack/react-router";
import { ArtifactsPage } from "@/components/yaronetic/artifacts-page";

export const Route = createFileRoute("/artifacts")({
  head: () => ({ meta: [{ title: "Артефакты · VVVion" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: ArtifactsPage,
});
