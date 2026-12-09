import { createFileRoute } from "@tanstack/react-router";
import { PublicCircleStory } from "@/components/yaronetic/circle-stories";

export const Route = createFileRoute("/story/$id")({
  head: () => ({ meta: [
    { title: "VVVion · Stories" },
    { name: "robots", content: "noindex, nofollow" },
    { name: "referrer", content: "no-referrer" },
  ] }),
  component: StoryPage,
});

function StoryPage() {
  const { id } = Route.useParams();
  return <PublicCircleStory key={id} id={id} />;
}
