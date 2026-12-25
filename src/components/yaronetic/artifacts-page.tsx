import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Bookmark, Pencil, Plus, Search, Trash2, X } from "lucide-react";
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
import { deleteSavedArtifact, listSavedArtifacts, renameSavedArtifact, type SavedArtifact } from "@/lib/social/saved-artifacts";
import { handDraft } from "./artifact-context";
import { useKindLabel } from "./artifact-card";
import { ArtifactPanel } from "./artifact-panel";
import { FileFace } from "./file-tile";
import { FORGE_TASK_KEY } from "./forge-text";
import { keepsArtifacts, setKeepsArtifacts } from "./use-kept-artifacts";
import { PageLoader } from "./page-loader";
import { WorkspaceDock } from "./workspace-dock";
import "./artifacts.css";

type Entry = Artifact & { savedId?: string; auto?: boolean };
type Filter = "all" | ArtifactKind;
const KINDS = ["html", "file", "document", "svg", "code"] as const;
const ChatFilePreview = lazy(() => import("./chat-file-preview"));
const PAGE = 24;

/** Another person's history on a shared device is never read. */
async function ownChats(userId: string | null): Promise<Chat[]> {
  let owner: string | null = null;
  try { owner = localStorage.getItem(PREF_CHAT_OWNER); } catch { /* private mode */ }
  const mine = userId ? owner === userId : !owner || owner === GUEST_OWNER;
  const local = mine ? await loadChats().catch(() => []) : [];
  return local.length || !userId ? local : listCloudChats();
}

export function ArtifactsPage() {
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
  const [auto, setAuto] = useState(true);
  useEffect(() => setAuto(keepsArtifacts()), []);

  const load = useCallback(async () => {
    setFailed(false);
    const [chats, saved] = await Promise.allSettled([ownChats(userId), userId ? listSavedArtifacts() : Promise.resolve([])]);
    setFailed(chats.status === "rejected" || saved.status === "rejected");
    setData({ chats: chats.status === "fulfilled" ? chats.value : [], saved: saved.status === "fulfilled" ? saved.value : [] });
  }, [userId]);
  useEffect(() => { if (!isPending) void load(); }, [isPending, load]);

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
  const matching = entries.filter((item) => (!savedOnly || item.savedId) &&
    (!words || `${artifactHeading(item)} ${item.title} ${item.chatTitle}`.toLowerCase().includes(words)));
  const present = KINDS.filter((kind) => entries.some((item) => item.kind === kind));
  const visible = matching.filter((item) => filter === "all" || item.kind === filter);
  const current = entries.find((item) => item.key === open);
  const search = lang === "ru" ? {} : { lang };
  const file = current ? artifactFile(current) : null;
  const project = current ? forgeProjectOf(current.key) : null;

  function create(text = "") {
    if (text) handDraft(text);
    void navigate({ to: "/", search: { ...search, new: true } });
  }
  async function change(action: () => Promise<unknown>) {
    try {
      await action();
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tx({ ru: "Не удалось изменить", en: "Couldn’t update", kk: "Өзгертілмеді" }));
    }
  }
  function rename(item: Entry) {
    const title = window.prompt(tx({ ru: "Название артефакта", en: "Artifact name", kk: "Артефакт атауы" }), item.title)?.trim();
    if (title && title !== item.title) void change(() => renameSavedArtifact({ data: { id: item.savedId!, title } }));
  }
  function remove(item: Entry) {
    if (window.confirm(tx({ ru: `Убрать «${item.title}» из сохранённых?`, en: `Remove “${item.title}” from saved?`, kk: `«${item.title}» сақталғандардан алынсын ба?` })))
      void change(() => deleteSavedArtifact({ data: item.savedId! }));
  }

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
          <h1>{tx({ ru: "Артефакты", en: "Artifacts", kk: "Артефактілер" })}</h1>
          <button type="button" className="press wp-button wp-primary" onClick={() => create()}><Plus aria-hidden />{tx({ ru: "Создать", en: "Create", kk: "Жасау" })}</button>
        </header>
        {failed ? (
          <p role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted">
            {tx({ ru: "Загрузилось не всё.", en: "Some artifacts didn’t load.", kk: "Барлығы жүктелмеді." })}
            <button type="button" className="press wp-button" onClick={() => void load()}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button>
          </p>
        ) : null}
        {!data ? <PageLoader /> : !entries.length ? (
          <div className="wp-empty">
            <strong>{tx({ ru: "Здесь появится то, что вы создадите в чате", en: "What you make in chat appears here", kk: "Чатта жасағаныңыз осында пайда болады" })}</strong>
            <p>{tx({ ru: "Страницы, графика, документы и большие файлы кода. Каждая правка сохраняется как новая версия.", en: "Pages, graphics, documents and long code files. Every edit is kept as a new version.", kk: "Беттер, графика, құжаттар және ұзын код файлдары. Әр түзету жаңа нұсқа болып сақталады." })}</p>
            <div className="flex flex-wrap gap-2">
              {[
                { name: tx({ ru: "Сайт-визитка", en: "Personal site", kk: "Визитка-сайт" }), text: tx({ ru: "Сделай одностраничный сайт-визитку. Сначала спроси, чем я занимаюсь.", en: "Make a one-page personal site. First ask what I do.", kk: "Бір беттік визитка-сайт жаса. Алдымен немен айналысатынымды сұра." }) },
                { name: tx({ ru: "Мини-игра", en: "Mini game", kk: "Шағын ойын" }), text: tx({ ru: "Сделай простую игру на одной HTML-странице, чтобы работала и на телефоне.", en: "Make a simple game in one HTML page that also works on a phone.", kk: "Телефонда да жұмыс істейтін бір HTML бетте қарапайым ойын жаса." }) },
                { name: tx({ ru: "Калькулятор", en: "Calculator", kk: "Калькулятор" }), text: tx({ ru: "Сделай калькулятор личного бюджета на одной HTML-странице.", en: "Make a personal budget calculator in one HTML page.", kk: "Бір HTML бетте жеке бюджет калькуляторын жаса." }) },
              ].map((item) => <button key={item.name} type="button" className="press wp-button" onClick={() => create(item.text)}>{item.name}</button>)}
            </div>
          </div>
        ) : (
          <>
            <div className="ag-tools">
              <div className="ag-search">
                <Search aria-hidden="true" />
                <input type="search" className="field" value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE); }} enterKeyHint="search"
                  aria-label={tx({ ru: "Найти артефакт", en: "Find an artifact", kk: "Артефакт іздеу" })} placeholder={tx({ ru: "Название или чат", en: "Name or chat", kk: "Атауы немесе чат" })} />
                {query ? <button type="button" className="press" onClick={() => setQuery("")} aria-label={tx({ ru: "Очистить поиск", en: "Clear search", kk: "Іздеуді тазалау" })}><X aria-hidden="true" /></button> : null}
              </div>
              {userId ? (
                <button type="button" className="press ag-saved" aria-pressed={savedOnly} onClick={() => { setSavedOnly(!savedOnly); setShown(PAGE); }}
                  aria-label={tx({ ru: "Только сохранённые", en: "Saved only", kk: "Тек сақталғандар" })} title={tx({ ru: "Только сохранённые", en: "Saved only", kk: "Тек сақталғандар" })}>
                  <Bookmark aria-hidden="true" />
                </button>
              ) : null}
              {filters.length ? (
                <div className="ag-filter" role="group" aria-label={tx({ ru: "Тип", en: "Type", kk: "Түрі" })}>
                  {filters.map((id) => (
                    <button key={id} type="button" className="press" aria-pressed={filter === id} onClick={() => { setFilter(id); setShown(PAGE); }}>
                      {plural[id]} <span>{id === "all" ? matching.length : matching.filter((item) => item.kind === id).length}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {!visible.length ? (
              <div className="wp-empty">
                <p>{savedOnly && !entries.some((item) => item.savedId)
                  ? tx({ ru: "Сохранённых пока нет. Откройте артефакт и нажмите «Сохранить».", en: "Nothing saved yet. Open an artifact and press Save.", kk: "Әзірге сақталғаны жоқ. Артефактіні ашып, «Сақтау» түймесін басыңыз." })
                  : tx({ ru: "Ничего не нашлось.", en: "Nothing found.", kk: "Ештеңе табылмады." })}</p>
                <button type="button" className="press wp-button" onClick={reset}>{tx({ ru: "Показать все", en: "Show all", kk: "Барлығын көрсету" })}</button>
              </div>
            ) : null}
            <div className="ag-grid">
              {visible.slice(0, shown).map((item) => {
                const name = artifactHeading(item);
                const code = item.versions[item.versions.length - 1].code;
                return (
                  <article key={item.key} className="ag-item">
                    <button type="button" className="press" onClick={() => setOpen(item.key)}>
                      <div className="ag-thumb" aria-hidden="true">
                        {/* Thumbnails never run scripts. */}
                        {item.kind === "html" || item.kind === "svg"
                          ? <iframe tabIndex={-1} loading="lazy" title="" sandbox="" referrerPolicy="no-referrer" srcDoc={artifactPreview(item.kind, code)} />
                          : item.kind === "file" ? <FileFace name={artifactFile(item)?.name ?? name} />
                          : item.kind === "document" ? <p>{documentExcerpt(code)}</p> : <pre>{code.slice(0, 900)}</pre>}
                      </div>
                      <div className="ag-meta">
                        <strong>{name}</strong>
                        <span>{[item.kind === "file" ? item.lang.toUpperCase() : label(item.kind), forgeProjectOf(item.key) ? "Forge" : item.chatTitle].filter(Boolean).join(" · ")}</span>
                      </div>
                    </button>
                    {item.savedId ? (
                      <footer>
                        <span>{item.auto ? tx({ ru: "Сохранён сам", en: "Kept automatically", kk: "Өзі сақталды" }) : tx({ ru: "Сохранён", en: "Saved", kk: "Сақталған" })}</span>
                        <div>
                          <button type="button" className="press ap-icon" onClick={() => rename(item)} aria-label={`${tx({ ru: "Переименовать", en: "Rename", kk: "Атын өзгерту" })}: ${item.title}`}><Pencil aria-hidden /></button>
                          <button type="button" className="press ap-icon" onClick={() => remove(item)} aria-label={`${tx({ ru: "Убрать из сохранённых", en: "Remove from saved", kk: "Сақталғандардан алу" })}: ${item.title}`}><Trash2 aria-hidden /></button>
                        </div>
                      </footer>
                    ) : null}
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
      <div className="wd-page"><WorkspaceDock active="artifacts" /></div>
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
