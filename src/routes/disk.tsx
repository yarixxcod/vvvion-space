import { createFileRoute } from "@tanstack/react-router";
import { StoragePage } from "@/components/yaronetic/storage-page";

export const Route = createFileRoute("/disk")({
  head: () => ({ meta: [{ title: "Хранилище · VVVion" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: StoragePage,
});
