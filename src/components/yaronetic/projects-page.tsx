import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Bookmark, CodeXml, Copy, Eye, FolderPlus, Link2, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { listCloudChats } from "@/lib/ai/cloud";
import { GUEST_OWNER } from "@/lib/ai/chat-owner";
import { loadChats } from "@/lib/ai/db";
import { PREF_CHAT_OWNER, showChatTitle } from "@/lib/ai/defaults";
import type { Chat } from "@/lib/ai/types";
import { artifactFile, artifactFileName, forgeProjectOf, artifactHeading, artifactPreview, documentExcerpt, extractArtifacts, revisePrompt, type Artifact, type ArtifactKind } from "@/lib/artifacts";
import { chatFileTarget } from "@/lib/chat-links";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useLang, useTx } from "@/lib/lang";
import { MAX_FORGE_FILE } from "@/lib/forge-project";
import { forgeDisk } from "@/lib/social/forge-disk";
import { busyForge } from "@/lib/social/forge-runs";
import { dropProjectLink, peekProjectLink, shareProject } from "@/lib/social/project-links";
import { deleteSavedArtifact, listSavedArtifacts, renameSavedArtifact, type SavedArtifact } from "@/lib/social/saved-artifacts";
import { handDraft } from "./artifact-context";
import { useKindLabel } from "./artifact-card";
import { ArtifactPanel } from "./artifact-panel";
import { FileFace } from "./file-tile";
import { HoldSheet } from "./hold-sheet";
import { ShareBox } from "./share-box";
import { Spinner } from "./spinner";
import { FORGE_IDEAS, FORGE_TASK_KEY } from "./forge-text";
import { keepsArtifacts, setKeepsArtifacts } from "./use-kept-artifacts";
import { PageLoader } from "./page-loader";
import { WorkBack, WorkMenu } from "./main-menu";
import "./artifacts.css";

type Entry = Artifact & { savedId?: string; auto?: boolean };
type Filter = "all" | ArtifactKind;
const KINDS = ["html", "file", "document", "svg", "code"] as const;
const ChatFilePreview = lazy(() => import("./chat-file-preview"));
const PAGE = 24;
type Project = { id: string; name: string; date: string; status: string | null };
const cleanName = (name: string) => name.replace(/\.forge\.json$/, "");

/** The page of a project as it looks now. Pictures of pages never run scripts. */
function Thumb({ item }: { item: Artifact }) {
  const code = item.versions[item.versions.length - 1].code;
  return (
    <div className="ag-thumb" aria-hidden="true">
      {item.kind === "html" || item.kind === "svg"
        ? <iframe tabIndex={-1} loading="lazy" title="" sandbox="" referrerPolicy="no-referrer" srcDoc={artifactPreview(item.kind, code)} />
        : item.kind === "file" ? <FileFace name={artifactFile(item)?.name ?? artifactHeading(item)} />
        : item.kind === "document" ? <p>{documentExcerpt(code)}</p> : <pre>{code.slice(0, 900)}</pre>}
    </div>
  );
}

/** Another person's history on a shared device is never read. */
async function ownChats(userId: string | null): Promise<Chat[]> {
  let owner: string | null = null;
  try { owner = localStorage.getItem(PREF_CHAT_OWNER); } catch { /* private mode */ }
  const mine = userId ? owner === userId : !owner || owner === GUEST_OWNER;
  const local = mine ? await loadChats().catch(() => []) : [];
  return local.length || !userId ? local : listCloudChats();
}

/** Everything the person has made with the models: projects of Forge and finished things from the chats, in one place. */
export function ProjectsPage() {
  const tx = useTx();
  const lang = useLang();
  const label = useKindLabel();
  const navigate = useNavigate();
  const { user, isPending } = useCurrentUserState();
  const userId = user && !user.isDevFallback ? user.id : null;
  const [data, setData] = useState<{ chats: Chat[]; saved: SavedArtifact[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [savedOnly, setSavedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  // The search leads straight to one thing.
  useEffect(() => { const item = new URLSearchParams(window.location.search).get("item"); if (item) setOpen(item.slice(0, 300)); }, []);
  const [auto, setAuto] = useState(true);
  const [projects, setProjects] = useState<{ rows: Project[]; more: boolean } | null>(null);
  const [building, setBuilding] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<{ project?: Project; item?: Entry } | null>(null);
  const [share, setShare] = useState<Entry | null>(null);
  const [sure, setSure] = useState(false);
  /** The new name while it is typed in the menu of a card. */
  const [naming, setNaming] = useState<string | null>(null);
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setAuto(keepsArtifacts()), []);

  const load = useCallback(async () => {
    setFailed(false);
    const [chats, saved] = await Promise.allSettled([ownChats(userId), userId ? listSavedArtifacts() : Promise.resolve([])]);
    setFailed(chats.status === "rejected" || saved.status === "rejected");
    setData({ chats: chats.status === "fulfilled" ? chats.value : [], saved: saved.status === "fulfilled" ? saved.value : [] });
  }, [userId]);
  useEffect(() => { if (!isPending) void load(); }, [isPending, load]);
  const loadProjects = useCallback(async (offset = 0) => {
    if (!userId) { setProjects({ rows: [], more: false }); return; }
    try {
      const out = await forgeDisk({ data: { op: "list", offset } });
      if (out.op === "list") setProjects((now) => ({ rows: offset ? [...(now?.rows ?? []), ...out.rows] : [...out.rows], more: out.more }));
    } catch { setProjects((now) => now ?? { rows: [], more: false }); }
  }, [userId]);
  useEffect(() => { if (!isPending) void loadProjects(); }, [isPending, loadProjects]);
  // While the server builds something, its card tells how far it has gone.
  const works = projects?.rows.some((row) => row.status === "running" || row.status === "queued") ?? false;
  useEffect(() => {
    if (!works) return;
    let gone = false;
    const look = async () => {
      if (document.hidden) return;
      const rows = await busyForge().catch(() => null);
      if (gone || !rows) return;
      setBuilding((before) => {
        const now = Object.fromEntries(rows.map((row) => [row.project, row.steps > 1 ? `${Math.min(row.steps, row.step + 1)}/${row.steps}` : ""]));
        if (Object.keys(before).some((id) => !(id in now)) || !rows.length) { void loadProjects(); void load(); }
        return now;
      });
    };
    void look();
    const timer = window.setInterval(() => void look(), 3_000);
    return () => { gone = true; window.clearInterval(timer); };
  }, [works, load, loadProjects]);

  const entries = useMemo<Entry[]>(() => {
    if (!data) return [];
    const live = data.chats.flatMap((chat) => extractArtifacts({ id: chat.id, title: showChatTitle(chat.title), messages: chat.messages }));
    const saved = new Map(data.saved.map((item) => [item.key, item]));
    const merged: Entry[] = live.map((item) => {
      const kept = saved.get(item.key);
      saved.delete(item.key);
      return kept ? { ...item, title: kept.title, savedId: kept.savedId, auto: kept.auto } : item;
    });
    return [...merged, ...saved.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [data]);
  const words = query.trim().toLowerCase();
  const alive = new Set((projects?.rows ?? []).map((row) => row.id));
  const kept = new Map(entries.flatMap((item) => { const id = forgeProjectOf(item.key); return id ? [[id, item] as const] : []; }));
  const shownProjects = (projects?.rows ?? []).filter((row) => !words || row.name.toLowerCase().includes(words));
  // A project has its own card above; without its files only the finished page is left, and it stays here.
  const things = entries.filter((item) => !alive.has(forgeProjectOf(item.key) ?? ""));
  const matching = things.filter((item) => (!savedOnly || item.savedId) &&
    (!words || `${artifactHeading(item)} ${item.title} ${item.chatTitle}`.toLowerCase().includes(words)));
  const present = KINDS.filter((kind) => things.some((item) => item.kind === kind));
  const visible = matching.filter((item) => filter === "all" || item.kind === filter);
  const current = entries.find((item) => item.key === open);
  const search = lang === "ru" ? {} : { lang };
  const file = current ? artifactFile(current) : null;
  const project = current ? forgeProjectOf(current.key) : null;

  function create(text = "") {
    if (text) handDraft(text);
    void navigate({ to: "/", search: { ...search, new: true } });
  }
  /** A new project of Forge that begins with these words. */
  const begin = (task: string) => void navigate({ to: "/forge", search: { ...search, task: task.trim().slice(0, 2_000) } });
  const openMenu = (next: { project?: Project; item?: Entry }) => { setSure(false); setNaming(null); setMenu(next); };
  const openProject = (id?: string) => void navigate({ to: "/forge", search: { ...search, ...(id ? { project: id } : {}) } });
  async function act(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try { await work(); setMenu(null); await Promise.all([loadProjects(), load()]); }
    catch (error) { toast.error(error instanceof Error && error.message ? error.message : tx({ ru: "Не получилось", en: "That did not work", kk: "Болмады" })); }
    setBusy(false);
  }
  async function rename() {
    const name = naming?.trim(), row = menu?.project, item = menu?.item;
    if (!name) return;
    if (!row) { if (item?.savedId) await act(() => renameSavedArtifact({ data: { id: item.savedId!, title: name } })); return; }
    await act(async () => {
      const now = await forgeDisk({ data: { op: "open", id: row.id } });
      if (now.op !== "open") throw new Error();
      const saved = await forgeDisk({ data: { op: "save", id: row.id, version: now.version, body: JSON.stringify({ ...JSON.parse(now.body), name }) } });
      if (saved.op !== "saved") throw new Error(tx({ ru: "Проект сейчас меняется. Попробуйте позже.", en: "The project is changing now. Try later.", kk: "Жоба қазір өзгеруде. Кейінірек көріңіз." }));
    });
  }
  /** A page from the chat goes on as a project with files, history and steps on the server. */
  async function grow(item: Entry) {
    const code = item.versions[item.versions.length - 1].code;
    if (code.length > MAX_FORGE_FILE) { toast.error(tx({ ru: "Страница слишком большая для Forge: до 24 000 знаков.", en: "The page is too large for Forge: up to 24,000 characters.", kk: "Бет Forge үшін тым үлкен: 24 000 таңбаға дейін." })); return; }
    await act(async () => {
      const made = await forgeDisk({ data: { op: "save", id: "", version: "", body: JSON.stringify({ name: item.title, files: [{ path: item.kind === "svg" ? "picture.svg" : "index.html", content: code }], history: [] }) } });
      if (made.op !== "saved") throw new Error(tx({ ru: "На Диске нет места", en: "The Disk is full", kk: "Дискіде орын жоқ" }));
      openProject(made.id);
    });
  }
  const option = (Icon: typeof Eye, label: string, onClick: () => void, danger = false) => (
    <button type="button" className={`press pj-option${danger ? " text-danger" : ""}`} disabled={busy} onClick={onClick}><Icon aria-hidden />{label}</button>
  );

  const plural: Record<Filter, string> = {
    all: tx({ ru: "Все", en: "All", kk: "Барлығы" }),
    html: tx({ ru: "Страницы", en: "Pages", kk: "Беттер" }),
    document: tx({ ru: "Документы", en: "Documents", kk: "Құжаттар" }),
    svg: tx({ ru: "Графика", en: "Graphics", kk: "Графика" }),
    code: tx({ ru: "Код", en: "Code", kk: "Код" }),
    file: tx({ ru: "Файлы", en: "Files", kk: "Файлдар" }),
  };
  // Only the kinds this person has: no empty choices and nothing to scroll sideways.
  const filters: Filter[] = present.length > 1 ? ["all", ...present] : [];
  const reset = () => { setFilter("all"); setSavedOnly(false); setQuery(""); setShown(PAGE); };
  return (
    <div className="wp">
      <main className="wp-main">
        <header>
          <WorkBack />
          <h1 className="isle isle--title"><span>{tx({ ru: "Проекты", en: "Projects", kk: "Жобалар" })}</span></h1>
          <button type="button" className="press wp-button" onClick={() => openProject()}><CodeXml aria-hidden />Forge</button>
        </header>
        {userId ? <form className="pj-new" onSubmit={(event) => { event.preventDefault(); if (wish.trim()) begin(wish); }}>
          <textarea rows={2} value={wish} maxLength={2_000} onChange={(event) => setWish(event.target.value)} aria-label={tx({ ru: "Что создать", en: "What to create", kk: "Не жасау керек" })}
            placeholder={tx({ ru: "Что создать? Сайт, игру, калькулятор…", en: "What to create? A site, a game, a calculator…", kk: "Не жасау керек? Сайт, ойын, калькулятор…" })}
            onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && wish.trim()) { event.preventDefault(); begin(wish); } }} />
          {wish.trim() ? null : <div className="pj-ideas">{FORGE_IDEAS[lang].map((idea) => <button key={idea.name} type="button" className="press" onClick={() => setWish(idea.task)}>{idea.name}</button>)}</div>}
          {wish.trim() ? <div className="pj-go">
            <button type="button" className="press wp-button" onClick={() => create(wish.trim())}>{tx({ ru: "Одной страницей в чате", en: "As one page in the chat", kk: "Чатта бір бетпен" })}</button>
            <button type="submit" className="press wp-button wp-primary"><Plus aria-hidden />{tx({ ru: "Проект в Forge", en: "A project in Forge", kk: "Forge жобасы" })}</button>
          </div> : null}
        </form> : null}
        {failed ? (
          <p role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted">
            {tx({ ru: "Загрузилось не всё.", en: "Not everything loaded.", kk: "Барлығы жүктелмеді." })}
            <button type="button" className="press wp-button" onClick={() => void load()}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button>
          </p>
        ) : null}
        {!data || !projects ? <PageLoader /> : !entries.length && !projects.rows.length ? (
          <div className="wp-empty">
            <strong>{tx({ ru: "Здесь будет всё, что вы создадите с ИИ", en: "Everything you make with AI will be here", kk: "ЖИ-мен жасағаныңыз осында болады" })}</strong>
            <p>{tx({ ru: "Сайты и игры собираются в Forge: работа идёт на сервере, даже если закрыть страницу. Готовое из чата попадает сюда само, с историей версий.", en: "Sites and games are built in Forge: the work goes on even with the page closed. Finished things from the chat come here by themselves, with their versions.", kk: "Сайттар мен ойындар Forge-та жиналады: бет жабық болса да жұмыс жүреді. Чаттағы дайын нәрсе нұсқаларымен өзі түседі." })}</p>
            {userId ? null : <div className="flex flex-wrap gap-2">{FORGE_IDEAS[lang].map((idea) => <button key={idea.name} type="button" className="press wp-button" onClick={() => create(idea.task)}>{idea.name}</button>)}</div>}
          </div>
        ) : (
          <>
            <div className="ag-tools">
              <div className="ag-search">
                <Search aria-hidden="true" />
                <input type="search" className="field" value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE); }} enterKeyHint="search"
                  aria-label={tx({ ru: "Найти проект", en: "Find a project", kk: "Жоба іздеу" })} placeholder={tx({ ru: "Название или чат", en: "Name or chat", kk: "Атауы немесе чат" })} />
                {query ? <button type="button" className="press" onClick={() => setQuery("")} aria-label={tx({ ru: "Очистить поиск", en: "Clear search", kk: "Іздеуді тазалау" })}><X aria-hidden="true" /></button> : null}
              </div>
              {userId ? (
                <button type="button" className="press ag-saved" aria-pressed={savedOnly} onClick={() => { setSavedOnly(!savedOnly); setShown(PAGE); }}
                  aria-label={tx({ ru: "Только сохранённые", en: "Saved only", kk: "Тек сақталғандар" })} title={tx({ ru: "Только сохранённые", en: "Saved only", kk: "Тек сақталғандар" })}>
                  <Bookmark aria-hidden="true" />
                </button>
              ) : null}
              {shownProjects.length ? null : filters.length ? (
                <div className="ag-filter" role="group" aria-label={tx({ ru: "Тип", en: "Type", kk: "Түрі" })}>
                  {filters.map((id) => (
                    <button key={id} type="button" className="press" aria-pressed={filter === id} onClick={() => { setFilter(id); setShown(PAGE); }}>
                      {plural[id]} <span>{id === "all" ? matching.length : matching.filter((item) => item.kind === id).length}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {shownProjects.length ? (
              <section className="pj-part" aria-label="Forge">
                <div className="ag-grid">
                  {shownProjects.map((row) => {
                    const item = kept.get(row.id);
                    const live = row.id in building || row.status === "running" || row.status === "queued";
                    return (
                      <article key={row.id} className="ag-item pj-card" data-live={live || undefined}>
                        <button type="button" className="press" onClick={() => openProject(row.id)}>
                          {item ? <Thumb item={item} /> : <div className="ag-thumb pj-blank" aria-hidden="true"><CodeXml /></div>}
                          <div className="ag-meta">
                            <strong>{cleanName(row.name)}</strong>
                            <span>{live ? <><Spinner className="size-3.5" /> {tx({ ru: "Собирается", en: "Building", kk: "Жиналуда" })} {building[row.id] ?? ""}</>
                              : `Forge · ${new Date(row.date).toLocaleDateString(lang)}${row.status === "failed" ? ` · ${tx({ ru: "остановился", en: "stopped", kk: "тоқтады" })}` : ""}`}</span>
                          </div>
                        </button>
                        <button type="button" className="press ap-icon pj-more" aria-label={`${tx({ ru: "Действия", en: "Actions", kk: "Әрекеттер" })}: ${cleanName(row.name)}`} onClick={() => openMenu({ project: row, item })}><MoreHorizontal aria-hidden /></button>
                      </article>
                    );
                  })}
                </div>
                {projects.more && !words ? <button type="button" className="press wp-button mt-4" onClick={() => void loadProjects(projects.rows.length)}>{tx({ ru: "Ещё проекты", en: "More projects", kk: "Тағы жобалар" })}</button> : null}
              </section>
            ) : null}
            {shownProjects.length && things.length ? <h2 className="pj-title">{tx({ ru: "Готовое из чата", en: "Finished in the chat", kk: "Чаттағы дайын" })}</h2> : null}
            {shownProjects.length && things.length && filters.length ? <div className="ag-filter pj-filter" role="group" aria-label={tx({ ru: "Тип", en: "Type", kk: "Түрі" })}>
              {filters.map((id) => <button key={id} type="button" className="press" aria-pressed={filter === id} onClick={() => { setFilter(id); setShown(PAGE); }}>{plural[id]} <span>{id === "all" ? matching.length : matching.filter((item) => item.kind === id).length}</span></button>)}
            </div> : null}
            {!visible.length && (things.length || !shownProjects.length) ? (
              <div className="wp-empty">
                <p>{savedOnly && !entries.some((item) => item.savedId)
                  ? tx({ ru: "Сохранённых пока нет. Откройте страницу или документ и нажмите «Сохранить».", en: "Nothing saved yet. Open a page or a document and press Save.", kk: "Әзірге сақталғаны жоқ. Бетті не құжатты ашып, «Сақтау» түймесін басыңыз." })
                  : tx({ ru: "Ничего не нашлось.", en: "Nothing found.", kk: "Ештеңе табылмады." })}</p>
                <button type="button" className="press wp-button" onClick={reset}>{tx({ ru: "Показать все", en: "Show all", kk: "Барлығын көрсету" })}</button>
              </div>
            ) : null}
            <div className="ag-grid">
              {visible.slice(0, shown).map((item) => {
                const name = artifactHeading(item);
                return (
                  <article key={item.key} className="ag-item pj-card">
                    <button type="button" className="press" onClick={() => setOpen(item.key)}>
                      <Thumb item={item} />
                      <div className="ag-meta">
                        <strong>{name}</strong>
                        <span>{[item.kind === "file" ? item.lang.toUpperCase() : label(item.kind), item.savedId && !item.auto ? tx({ ru: "сохранён", en: "saved", kk: "сақталған" }) : "", forgeProjectOf(item.key) ? "Forge" : item.chatTitle].filter(Boolean).join(" · ")}</span>
                      </div>
                    </button>
                    {item.savedId || item.kind !== "file" ? <button type="button" className="press ap-icon pj-more" onClick={() => openMenu({ item })} aria-label={`${tx({ ru: "Действия", en: "Actions", kk: "Әрекеттер" })}: ${item.title}`}><MoreHorizontal aria-hidden /></button> : null}
                  </article>
                );
              })}
            </div>
            {visible.length > shown ? <button type="button" className="press wp-button mt-5" onClick={() => setShown((count) => count + PAGE)}>{tx({ ru: "Показать ещё", en: "Show more", kk: "Тағы көрсету" })}</button> : null}
          </>
        )}
        {userId && data ? (
          <label className="ag-auto">
            <input type="checkbox" checked={auto} onChange={(event) => { setAuto(event.target.checked); setKeepsArtifacts(event.target.checked); }} />
            <span>{tx({ ru: "Сохранять готовое из чата автоматически", en: "Keep finished chat results automatically", kk: "Чаттағы дайын нәтижені автоматты сақтау" })}
              <small>{tx({ ru: "Страницы, графика, большие документы и файлы кода. Проекты Forge и файлы агента сохраняются всегда.", en: "Pages, graphics, longer documents and code files. Forge projects and the agent’s files are always kept.", kk: "Беттер, графика, үлкен құжаттар және код файлдары. Forge жобалары мен агент файлдары әрқашан сақталады." })}</small></span>
          </label>
        ) : null}
      </main>
      <div className="wd-page"><WorkMenu section="projects" /></div>
      {menu ? (
        <HoldSheet title={menu.project ? cleanName(menu.project.name) : menu.item!.title} onClose={() => setMenu(null)}>
          {naming !== null ? <form className="pj-name" onSubmit={(event) => { event.preventDefault(); void rename(); }}>
            <input className="field" autoFocus value={naming} maxLength={80} aria-label={tx({ ru: "Название", en: "Name", kk: "Атауы" })} onChange={(event) => setNaming(event.target.value)} />
            <button type="submit" className="press wp-button wp-primary" disabled={busy || !naming.trim()}>{busy ? <Spinner /> : null}{tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}</button>
          </form> : <div className="pj-menu">
            {menu.project ? option(CodeXml, tx({ ru: "Открыть в Forge", en: "Open in Forge", kk: "Forge-та ашу" }), () => openProject(menu.project!.id)) : null}
            {menu.item && menu.item.kind !== "file" ? option(Eye, tx({ ru: "Просмотр и версии", en: "View and versions", kk: "Көру және нұсқалар" }), () => { setOpen(menu.item!.key); setMenu(null); }) : null}
            {menu.item?.savedId && menu.item.kind !== "file" ? option(Link2, tx({ ru: "Опубликовать по ссылке", en: "Publish by link", kk: "Сілтемемен жариялау" }), () => { setShare(menu.item!); setMenu(null); }) : null}
            {!menu.project && (menu.item?.kind === "html" || menu.item?.kind === "svg") ? option(FolderPlus, tx({ ru: "Продолжить как проект в Forge", en: "Go on as a Forge project", kk: "Forge жобасы ретінде жалғастыру" }), () => void grow(menu.item!)) : null}
            {menu.project ? <>
              {option(Pencil, tx({ ru: "Переименовать", en: "Rename", kk: "Атын өзгерту" }), () => setNaming(cleanName(menu.project!.name)))}
              {option(Copy, tx({ ru: "Сделать копию", en: "Make a copy", kk: "Көшірмесін жасау" }), () => void act(() => forgeDisk({ data: { op: "copy", id: menu.project!.id } }).then((out) => { if (out.op !== "saved") throw new Error(tx({ ru: "На Диске нет места", en: "The Disk is full", kk: "Дискіде орын жоқ" })); })))}
              {option(Trash2, sure ? tx({ ru: "Нажмите ещё раз: удалятся файлы и версии", en: "Tap again: files and versions will be deleted", kk: "Тағы басыңыз: файлдар мен нұсқалар жойылады" }) : tx({ ru: "Удалить проект", en: "Delete the project", kk: "Жобаны жою" }), () => { if (sure) void act(() => forgeDisk({ data: { op: "drop", id: menu.project!.id } })); else setSure(true); }, true)}
            </> : menu.item?.savedId ? <>
              {option(Pencil, tx({ ru: "Переименовать", en: "Rename", kk: "Атын өзгерту" }), () => setNaming(menu.item!.title))}
              {option(Trash2, sure ? tx({ ru: "Нажмите ещё раз, чтобы убрать", en: "Tap again to remove", kk: "Алып тастау үшін тағы басыңыз" }) : tx({ ru: "Убрать из сохранённых", en: "Remove from saved", kk: "Сақталғандардан алу" }), () => { if (sure) void act(() => deleteSavedArtifact({ data: menu.item!.savedId! })); else setSure(true); }, true)}
            </> : null}
          </div>}
        </HoldSheet>
      ) : null}
      {share?.savedId ? <ShareBox name={share.title} at="w" peek={() => peekProjectLink({ data: share.savedId! })} create={() => shareProject({ data: share.savedId! })} drop={() => dropProjectLink({ data: share.savedId! })} onClose={() => setShare(null)}
        note={tx({ ru: "Откроется последняя версия. После правок ссылка останется той же.", en: "It opens the latest version. The link stays the same after edits.", kk: "Соңғы нұсқасы ашылады. Түзетуден кейін сілтеме сол күйінде қалады." })} /> : null}
      {current && file ? <Suspense fallback={null}><ChatFilePreview file={chatFileTarget(file.url, window.location.origin) ?? { src: file.url, download: file.url }} label={file.name} onClose={() => setOpen(null)} /></Suspense>
      : current ? (
        <ArtifactPanel key={current.key} artifact={current} canSave={Boolean(userId)} saved={Boolean(current.savedId)} onSaved={() => void load()} onClose={() => setOpen(null)}
          reviseLabel={project ? tx({ ru: "Что изменить? Откроется Forge", en: "What should change? Opens Forge", kk: "Нені өзгерту керек? Forge ашылады" }) : tx({ ru: "Что изменить? Откроется чат", en: "What should change? Opens the chat", kk: "Нені өзгерту керек? Чат ашылады" })}
          onRevise={(wish) => {
            if (project) {
              try { sessionStorage.setItem(FORGE_TASK_KEY, wish); } catch { /* the project still opens */ }
              void navigate({ to: "/forge", search: { ...search, project } });
              return;
            }
            const inChat = data?.chats.some((chat) => chat.id === current.chatId);
            // Without the source chat the model has not seen the content, so it travels as an attachment.
            const code = current.versions[current.versions.length - 1].code;
            const text = revisePrompt(current.title, wish);
            handDraft(text, inChat ? current.chatId : "", inChat ? undefined : { name: artifactFileName(current), mime: "text/plain", text: code });
            void navigate({ to: "/", search: inChat ? { ...search, chat: current.chatId } : { ...search, new: true } });
          }} />
      ) : null}
    </div>
  );
}
