import { createFileRoute } from "@tanstack/react-router";
import { mobileError, mobileGet } from "@/lib/mobile/http.server";
import { openArticle } from "@/lib/news/article.server";

/** The full text of a news story for the reader of the app. */
const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor) =>
  openArticle(actor!.id, new URL(request.url).searchParams.get("url")).catch((error: unknown) => mobileError(422, error instanceof Error ? error.message : "Новость не открылась")), { timeoutMs: 45_000 });

export const Route = createFileRoute("/api/mobile/v1/article")({ server: { handlers: { GET: read, HEAD: read } } });
