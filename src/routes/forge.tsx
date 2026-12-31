import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { ChevronLeft, CodeXml } from "lucide-react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useLang } from "@/lib/lang";
import { WorkMenu } from "@/components/yaronetic/main-menu";
import { handDraft } from "@/components/yaronetic/artifact-context";
import { getForgeAccess } from "@/lib/social/forge-disk";

const Forge = lazy(() => import("@/components/yaronetic/forge").then(module => ({ default: module.Forge })));
const copy = {
  ru: { loading:"Проверяем доступ к Forge…", guest:"Войди в аккаунт, чтобы открыть свою студию.", login:"Войти", premium:"Студия кода доступна с VVVion Premium.", plans:"Смотреть Premium", page:"Сделать одной страницей в чате", blocked:"Доступ к студии ограничен для этого аккаунта.", error:"Не удалось проверить доступ. Попробуй ещё раз.", retry:"Повторить", back:"К проектам" },
  en: { loading:"Checking Forge access…", guest:"Sign in to open your workspace.", login:"Sign in", premium:"The code studio is included in VVVion Premium.", plans:"Explore Premium", page:"Make it as one page in the chat", blocked:"Forge access is restricted for this account.", error:"Couldn't check access. Try again.", retry:"Retry", back:"To Projects" },
  kk: { loading:"Forge қолжетімділігі тексерілуде…", guest:"Студияңызды ашу үшін аккаунтқа кіріңіз.", login:"Кіру", premium:"Код студиясы VVVion Premium жазылымымен қолжетімді.", plans:"Premium туралы", page:"Чатта бір бетпен жасау", blocked:"Бұл аккаунт үшін студияға кіру шектелген.", error:"Қолжетімділік тексерілмеді. Қайталап көріңіз.", retry:"Қайталау", back:"Жобаларға" },
};

export const Route = createFileRoute("/forge")({
  head: () => ({ meta: [{ title: "VVVion Forge" }, { name: "robots", content: "noindex, nofollow" }] }),
  // "task" only fills the field of a new project: nothing starts until the person sends it.
  validateSearch: (search: Record<string, unknown>): { project?: string; task?: string } => typeof search.project === "string" && /^[\w-]{8,80}$/.test(search.project) ? { project: search.project }
    : typeof search.task === "string" && search.task.trim() ? { task: search.task.trim().slice(0, 2_000) } : {},
  component: ForgePage,
});

type Access = Awaited<ReturnType<typeof getForgeAccess>> | "loading" | "error";
function ForgePage() {
  const lang = useLang();
  const navigate = useNavigate();
  const { project, task } = Route.useSearch();
  const [wish] = useState(task);
  // The words are taken once: opening the page again must not begin one more project.
  useEffect(() => { if (task) void navigate({ to: "/forge", search: (old: Record<string, unknown>) => ({ ...old, task: undefined }), replace: true } as never); }, [task, navigate]);
  const { isPending, user } = useCurrentUserState();
  const owner = !user?.isDevFallback ? user?.id : undefined;
  const [result, setResult] = useState<{ owner: string; access: Access }>();
  const [attempt, setAttempt] = useState(0);
  const words = copy[lang];
  const access = isPending ? "loading" : !owner ? "guest" : result?.owner === owner ? result.access : "loading";

  useEffect(() => {
    if (!owner || isPending) return;
    let current = true;
    const refresh = () => {
      if (document.hidden) return;
      void getForgeAccess().then(value => {
        if (current) setResult({ owner, access: value });
      }).catch(() => {
        if (current) setResult({ owner, access: "error" });
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      current = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [owner, isPending, attempt]);

  const loading = <p role="status" className="grid min-h-dvh place-items-center bg-bg px-4 text-muted">{words.loading}</p>;
  if (access === "loading") return loading;
  if (access === "allowed" && owner) return <Suspense fallback={loading}><Forge key={owner} owner={owner} openId={project} wish={wish} dock={<WorkMenu section="projects" inside="Forge" />}
    onClose={() => void navigate({ to: "/projects" })} /></Suspense>;
  const button = "inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-elev px-4 text-sm font-semibold hover:bg-subtle";
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-fg">
    <header className="isles">
      <Link className="press isle" to="/projects" search={{ lang } as never} aria-label={words.back}><ChevronLeft strokeWidth={2.25} aria-hidden="true" /></Link>
      <h1 className="isle isle--title font-serif"><span>Forge</span></h1>
    </header>
    <main className="grid flex-1 place-items-center p-4">
      <section className="w-full max-w-md rounded-3xl border border-line bg-elev p-5 sm:p-8">
        <CodeXml className="mb-4 size-8 text-accent" aria-hidden="true" />
        <h2 className="mb-2 text-2xl font-semibold">VVVion Forge</h2>
        <p className="text-muted">{access === "allowed" ? words.error : words[access]}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {access === "guest" && <Link className={button} to="/login" search={{ lang, redirect: "/forge" }}>{words.login}</Link>}
          {access === "premium" && <Link className={button} to="/" search={{ lang, place: "shop", s: "subs" }}>{words.plans}</Link>}
          {/* The idea is not lost without Premium: the chat makes a page of it for free. */}
          {access === "premium" && wish && <button type="button" className={button} onClick={() => { handDraft(wish); void navigate({ to: "/", search: { ...(lang === "ru" ? {} : { lang }), new: true } }); }}>{words.page}</button>}
          {access === "error" && <button type="button" className={button} onClick={() => { setResult(undefined); setAttempt(n => n + 1); }}>{words.retry}</button>}
          <Link className={button} to="/projects" search={{ lang } as never}>{words.back}</Link>
        </div>
      </section>
    </main>
    <div className="wd-page"><WorkMenu section="projects" inside="Forge" /></div>
    </div>
  );
}
