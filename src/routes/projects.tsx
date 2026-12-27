import { createFileRoute } from "@tanstack/react-router";
import { ProjectsPage } from "@/components/yaronetic/projects-page";

export const Route = createFileRoute("/projects")({
  head: () => ({ meta: [{ title: "Проекты · VVVion" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: ProjectsPage,
});
