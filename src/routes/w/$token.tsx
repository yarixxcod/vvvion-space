import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { Markdown } from "@/components/yaronetic/markdown";
import { Mark } from "@/components/yaronetic/mark";
import { artifactPreview } from "@/lib/artifacts";
import { useTx } from "@/lib/lang";
import { readSharedProject } from "@/lib/social/project-links";

const ROBOTS = "noindex, nofollow, noarchive, nosnippet, noimageindex";

export const Route = createFileRoute("/w/$token")({
  loader: async ({ params }) => {
    const row = await readSharedProject({ data: params.token });
    if (!row) throw notFound();
    return row;
  },
  headers: () => ({ "X-Robots-Tag": ROBOTS, "Cache-Control": "private, no-store" }),
  head: ({ loaderData }) => ({ meta: [{ title: loaderData ? `${loaderData.title} · VVVion` : "VVVion" }, { name: "robots", content: ROBOTS }, { name: "googlebot", content: ROBOTS }] }),
  component: SharedProjectPage,
});

/** Work of a person, shown to anyone with the link. A page runs in a sealed frame: no cookies, no account, no address of this site. */
function SharedProjectPage() {
  const row = Route.useLoaderData();
  const tx = useTx();
  return (
    <div className="flex h-dvh flex-col bg-bg text-fg">
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-2">
        <Link to="/" aria-label="VVVion"><Mark size={32} /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{row.title}</h1>
          <p className="truncate text-xs text-muted">{tx({ ru: "Сделано пользователем в VVVion", en: "Made by a user in VVVion", kk: "Пайдаланушы VVVion-да жасаған" })}</p>
        </div>
        <Link to="/" className="press inline-flex h-11 shrink-0 items-center rounded-2xl border border-line bg-elev px-3 text-sm">{tx({ ru: "Сделать своё", en: "Make your own", kk: "Өзіңіздікін жасау" })}</Link>
      </header>
      {row.kind === "html" || row.kind === "svg"
        ? <iframe title={row.title} className="min-h-0 w-full flex-1 bg-white" sandbox={row.kind === "html" ? "allow-scripts" : ""} referrerPolicy="no-referrer" srcDoc={artifactPreview(row.kind, row.code)} />
        : <main className="min-h-0 flex-1 overflow-auto"><div className="mx-auto max-w-3xl px-4 py-6">{row.kind === "document" ? <Markdown text={row.code} /> : <pre className="overflow-x-auto text-xs"><code>{row.code}</code></pre>}</div></main>}
    </div>
  );
}
