import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { Reader } from "@/components/yaronetic/library";
import { SharedGone } from "@/components/yaronetic/shared-top";
import { readSharedBook } from "@/lib/books/shelf";
import type { ShelfBook } from "@/lib/books/types";

const ROBOTS = "noindex, nofollow, noarchive, nosnippet, noimageindex";

export const Route = createFileRoute("/b/$token")({
  loader: async ({ params }) => {
    const row = await readSharedBook({ data: params.token });
    if (!row) throw notFound();
    return row;
  },
  headers: () => ({
    "X-Robots-Tag": ROBOTS,
    "Cache-Control": "private, no-store",
  }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData?.title ? `${loaderData.title} · книга` : "Книга" },
      { name: "robots", content: ROBOTS },
      { name: "googlebot", content: ROBOTS },
    ],
  }),
  component: BookLinkPage,
  notFoundComponent: () => <SharedGone text="Этой книги нет. Возможно, её убрали с полки или адрес неполный." />,
});

function BookLinkPage() {
  const data = Route.useLoaderData();
  const { token } = Route.useParams();
  const navigate = useNavigate();
  if (!data) {
    return <SharedGone text="Этой книги нет. Возможно, её убрали с полки или адрес неполный." />;
  }
  const book: ShelfBook = {
    id: data.id,
    ownerId: "",
    title: data.title,
    author: data.author,
    language: data.language,
    format: data.format,
    cover: data.cover,
    fileName: data.fileName,
    words: data.words,
    chapters: data.chapters,
    addedAt: Date.now(),
    openedAt: Date.now(),
    chapter: 0,
    ratio: 0,
  };
  return (
    <div className="h-dvh">
      <Reader
        book={book}
        linkToken={token}
        closeLabel="К чату"
        onClose={() => void navigate({ to: "/" })}
        onProgress={() => undefined}
      />
    </div>
  );
}
