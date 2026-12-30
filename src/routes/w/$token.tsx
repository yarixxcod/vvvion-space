import { createFileRoute, notFound } from "@tanstack/react-router";
import { Markdown } from "@/components/yaronetic/markdown";
import { SharedGone, SharedTop } from "@/components/yaronetic/shared-top";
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
  notFoundComponent: Gone,
});

function Gone() {
  const tx = useTx();
  return <SharedGone text={tx({ ru: "Этой работы нет. Возможно, доступ закрыли или адрес неполный.", en: "This work is gone: access was closed or the address is incomplete.", kk: "Бұл жұмыс жоқ: қолжетім жабылған немесе мекенжай толық емес." })} />;
}

/** Work of a person, shown to anyone with the link. A page runs in a sealed frame: no cookies, no account, no address of this site. */
function SharedProjectPage() {
  const row = Route.useLoaderData();
  const tx = useTx();
  return (
    <div className="st-page" data-fixed="">
      <SharedTop title={row.title} note={tx({ ru: "Сделано в VVVion", en: "Made in VVVion", kk: "VVVion-да жасалған" })} />
      {row.kind === "html" || row.kind === "svg"
        ? <iframe title={row.title} className="min-h-0 w-full flex-1 bg-white" sandbox={row.kind === "html" ? "allow-scripts" : ""} referrerPolicy="no-referrer" srcDoc={artifactPreview(row.kind, row.code)} />
        : <main className="min-h-0 flex-1 overflow-auto"><div className="mx-auto max-w-3xl px-4 py-6">{row.kind === "document" ? <Markdown text={row.code} /> : <pre className="overflow-x-auto text-xs"><code>{row.code}</code></pre>}</div></main>}
    </div>
  );
}
