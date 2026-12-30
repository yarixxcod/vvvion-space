import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { ArtifactOpener } from "@/components/yaronetic/artifact-context";
import { ArtifactPanel } from "@/components/yaronetic/artifact-panel";
import { CatalogArt } from "@/components/yaronetic/catalog-art";
import { PetFace } from "@/components/yaronetic/look-face";
import { SharedGone, SharedTop } from "@/components/yaronetic/shared-top";
import { Transcript } from "@/components/yaronetic/transcript";
import { readSharedChat } from "@/lib/ai/share";
import { extractArtifacts, findArtifact } from "@/lib/artifacts";
import { useLang, useTx } from "@/lib/lang";
import { readPublicMega } from "@/lib/social/mega";

const ROBOTS = "noindex, nofollow, noarchive, nosnippet, noimageindex";

export const Route = createFileRoute("/s/$token")({
  loader: async ({ params }) => {
    const row = await readSharedChat({ data: params.token });
    if (row) return row;
    // Links to files of the Megadisk were given out with this address for a while.
    if (await readPublicMega({ data: { token: params.token, folder: null } })) throw redirect({ to: "/d/$token", params, search: { f: undefined } });
    throw notFound();
  },
  headers: () => ({
    "X-Robots-Tag": ROBOTS,
    "Cache-Control": "private, no-store",
  }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData?.title ? `${loaderData.title} · VVVion` : "VVVion" },
      { name: "robots", content: ROBOTS },
      { name: "googlebot", content: ROBOTS },
    ],
  }),
  component: SharedChatPage,
  notFoundComponent: Gone,
});

function Gone() {
  const tx = useTx();
  return <SharedGone text={tx({ ru: "Этой копии разговора нет. Возможно, её уже сняли или адрес неполный.", en: "This copy of the chat is gone, or the address is incomplete.", kk: "Бұл әңгіменің көшірмесі жоқ немесе мекенжай толық емес." })} />;
}

/** A conversation as its author sees it: the same assistant, steps of the agent, files, pages and presentations. */
function SharedChatPage() {
  const data = Route.useLoaderData();
  const { token } = Route.useParams();
  const tx = useTx();
  const lang = useLang();
  const { host, messages } = data;
  const artifacts = useMemo(() => extractArtifacts({ id: token, title: data.title, messages }), [token, data.title, messages]);
  const [open, setOpen] = useState<{ key: string; version: number } | null>(null);
  const openCode = useCallback((code: string) => {
    const hit = findArtifact(artifacts, code);
    if (hit) setOpen({ key: hit.artifact.key, version: hit.version });
  }, [artifacts]);
  const artifact = open ? artifacts.find((item) => item.key === open.key) : undefined;
  const day = new Date(data.createdAt).toLocaleDateString(lang === "kk" ? "kk-KZ" : lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <div className="st-page" data-fixed="">
      <SharedTop title={data.title} note={tx({ ru: `Копия разговора, ${day}`, en: `A copy of the chat, ${day}`, kk: `Әңгіменің көшірмесі, ${day}` })} />
      <div className="st-beside">
        <div className="flex min-h-0 flex-col">
          <ArtifactOpener.Provider value={openCode}>
            <Transcript messages={messages} streaming={false} readonly host={host} personaId={host.persona || undefined} assistantName={host.name} onRegenerate={() => undefined} onResend={() => undefined}
              intro={<div className="st-host">
                {host.persona ? <CatalogArt kind="personas" id={host.persona} className="size-16 shrink-0 rounded-full" sizes="64px" /> : <PetFace look={host.look} variant={host.face} mood="happy" size={64} />}
                <div className="min-w-0"><strong>{host.name || "VVVion"}</strong><span>{tx({ ru: "Отвечал в этом разговоре. Файлы и страницы ниже можно открыть.", en: "Answered in this chat. The files and pages below can be opened.", kk: "Осы әңгімеде жауап берді. Төмендегі файлдар мен беттерді ашуға болады." })}</span></div>
              </div>} />
          </ArtifactOpener.Provider>
        </div>
        {artifact && open ? <ArtifactPanel key={`${artifact.key}:${open.version}`} docked artifact={artifact} startVersion={open.version} canSave={false} onClose={() => setOpen(null)} /> : null}
      </div>
    </div>
  );
}
