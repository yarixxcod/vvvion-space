import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowUpRight, BookOpen, Bot, Clapperboard, Compass, FileText, Film, Folder, FolderKanban, Gamepad2, Hammer, HardDrive, Headphones, History, LifeBuoy, MessageCircle, MonitorSmartphone, Music2, Newspaper, Play, Scale, Search, Settings, ShoppingBag, Sparkles, UserRound, Wallet, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { pushBackLayer } from "@/lib/app-back";
import type { Lang } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { findPlaces, otherKeys, plain, SEARCH_FEW, SEARCH_KINDS, wordsOf, type SearchAnswer, type SearchItem, type SearchKind } from "@/lib/search-core";
import { searchEverything } from "@/lib/social/global-search";
import "./global-search.css";

export function searchLabel(lang: Lang) {
  return lang === "en" ? "Search VVVion" : lang === "kk" ? "VVVion бойынша іздеу" : "Поиск по VVVion";
}

/** What was chosen: an address of the site, a question to the model, or a thing that opens over the page. */
export type SearchPick = { path: string } | { ask: string } | { item: SearchItem };

const placeIcons: Record<string, LucideIcon> = {
  ai: Bot, chat: MessageCircle, feed: Newspaper, projects: FolderKanban, forge: Hammer, studio: Clapperboard, disk: HardDrive, play: Gamepad2, book: BookOpen, film: Film, music: Headphones, game: Gamepad2,
  services: Compass, service: Compass, bank: Wallet, shop: ShoppingBag, apps: MonitorSmartphone, settings: Settings, support: LifeBuoy, updates: Sparkles, legal: Scale,
};
const kindIcons: Record<SearchKind, LucideIcon> = { people: UserRound, chats: MessageCircle, ai: Bot, projects: FolderKanban, files: FileText, music: Music2, posts: Newspaper, books: BookOpen };
const kindNames: Record<SearchKind, Record<Lang, string>> = {
  people: { ru: "Люди", en: "People", kk: "Адамдар" }, chats: { ru: "Сообщения", en: "Messages", kk: "Хабарламалар" }, ai: { ru: "ИИ-чаты", en: "AI chats", kk: "ЖИ чаттары" },
  projects: { ru: "Проекты", en: "Projects", kk: "Жобалар" }, files: { ru: "Файлы", en: "Files", kk: "Файлдар" }, music: { ru: "Музыка", en: "Music", kk: "Музыка" },
  posts: { ru: "Лента", en: "Feed", kk: "Таспа" }, books: { ru: "Книги и видео", en: "Books and videos", kk: "Кітаптар мен видео" },
};

const RECENT = "vvvion.search.v1";
const readRecent = (owner: string): string[] => { try { const all = JSON.parse(localStorage.getItem(RECENT) ?? "{}") as Record<string, unknown>; return Array.isArray(all[owner]) ? (all[owner] as unknown[]).filter((row): row is string => typeof row === "string").slice(0, 8) : []; } catch { return []; } };
const keepRecent = (owner: string, rows: string[]) => { try { localStorage.setItem(RECENT, JSON.stringify({ [owner]: rows })); } catch { /* private mode */ } };

/** The found words stand out in the name. */
function Marked({ text, words }: { text: string; words: readonly string[] }) {
  const low = plain(text);
  if (low.length !== text.length || !words.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let from = 0;
  while (from < text.length) {
    let at = -1, size = 0;
    for (const word of words) { const next = low.indexOf(word, from); if (next >= 0 && (at < 0 || next < at || next === at && word.length > size)) { at = next; size = word.length; } }
    if (at < 0) break;
    parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + size)}</mark>);
    from = at + size;
  }
  return <>{parts}{text.slice(from)}</>;
}

type Row = { key: string; title: string; note: string; icon: LucideIcon; image?: string; round?: boolean; end?: LucideIcon; pick: SearchPick };
type Block = { key: string; title: string; kind?: SearchKind; full?: boolean; rows: Row[] };

export function GlobalSearch({ accountId, chats, close, onPick }: {
  accountId: string | null;
  chats: ReadonlyArray<{ id: string; title: string }>;
  close: () => void;
  onPick: (value: SearchPick) => void;
}) {
  const lang = useLang();
  const tx = useTx();
  const owner = accountId ?? "";
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SearchKind | "">("");
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>([]);
  const [answer, setAnswer] = useState<{ key: string; value: SearchAnswer; failed?: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const list = useId();
  const trimmed = query.trim().replace(/\s+/g, " ");
  const asked = `${kind}|${trimmed}`;
  const deep = Boolean(accountId) && trimmed.length >= 2;
  const waiting = deep && answer?.key !== asked;
  useEffect(() => pushBackLayer(close), [close]);
  useEffect(() => setRecent(readRecent(owner)), [owner]);
  useEffect(() => {
    if (!deep) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void searchEverything({ data: { query: trimmed, kind } }).then((value) => { if (current) setAnswer({ key: asked, value }); },
        () => { if (current) setAnswer({ key: asked, value: { query: trimmed, turned: "", groups: [] }, failed: true }); });
    }, 260);
    return () => { current = false; window.clearTimeout(timer); };
  }, [asked, deep, kind, trimmed]);

  // While the next answer is on its way the previous one stays: the list does not blink with every letter.
  const shown = deep && answer?.key.startsWith(`${kind}|`) ? answer : null;
  const turned = shown?.value.turned ?? "";
  const words = useMemo(() => wordsOf(turned || trimmed), [turned, trimmed]);
  const blocks = useMemo<Block[]>(() => {
    if (!trimmed) return [];
    const next: Block[] = [];
    const other = otherKeys(trimmed);
    const direct = kind ? [] : findPlaces(trimmed, lang, Boolean(accountId));
    const places = direct.length || kind || !other ? direct : findPlaces(other, lang, Boolean(accountId));
    if (places.length) next.push({ key: "places", title: tx({ ru: "Разделы и сервисы", en: "Sections and services", kk: "Бөлімдер мен қызметтер" }), rows: places.map((row) => ({ key: `place-${row.id}`, title: row.title, note: row.text, icon: placeIcons[row.icon] ?? Compass, image: row.cover || undefined, pick: { path: row.path } })) });
    const groups = shown?.value.groups ?? [];
    const local = !kind || kind === "ai" ? chats.filter((chat) => /^[A-Za-z0-9_-]{8,80}$/.test(chat.id) && words.length > 0 && words.every((word) => plain(chat.title).includes(word))).slice(0, kind ? 40 : SEARCH_FEW) : [];
    for (const id of SEARCH_KINDS) {
      let items = groups.find((group) => group.kind === id)?.items ?? [];
      if (id === "ai") { const have = new Set(items.map((item) => item.id)); items = [...local.filter((chat) => !have.has(chat.id)).map((chat) => ({ id: chat.id, title: chat.title, note: "", path: `/?chat=${chat.id}` })), ...items]; }
      if (!items.length) continue;
      next.push({ key: id, title: tx(kindNames[id]), kind: id, full: !kind && items.length >= SEARCH_FEW, rows: items.map((item) => ({
        key: `${id}-${item.id}`, title: item.title || tx({ ru: "Без названия", en: "Untitled", kk: "Атаусыз" }), note: item.note,
        icon: item.file?.folder ? Folder : item.artist ? UserRound : item.icon ? placeIcons[item.icon] ?? kindIcons[id] : kindIcons[id],
        image: item.person?.image ?? item.image, round: id === "people" || id === "posts" || Boolean(item.artist), end: item.song ? Play : undefined, pick: { item },
      })) });
    }
    return next;
  }, [accountId, chats, kind, lang, shown, trimmed, tx, words]);
  const rows = blocks.flatMap((block) => block.rows);
  const ask: Row | null = trimmed.length >= 2 && !kind ? { key: "ask", title: trimmed, note: tx({ ru: "Спросить ИИ", en: "Ask the AI", kk: "ЖИ-ден сұрау" }), icon: Sparkles, pick: { ask: trimmed } } : null;
  const all = ask ? [...rows, ask] : rows;
  const at = all.length ? Math.min(active, all.length - 1) : -1;
  useEffect(() => { if (at >= 0) document.getElementById(`${list}-${at}`)?.scrollIntoView({ block: "nearest" }); }, [at, list]);

  function choose(row: Row) {
    if (trimmed.length >= 2) keepRecent(owner, [trimmed, ...recent.filter((item) => plain(item) !== plain(trimmed))].slice(0, 8));
    onPick(row.pick);
  }
  const line = (row: Row, index: number, className = "gs-row") => {
    const Icon = row.icon, End = row.end ?? ArrowUpRight;
    return <div key={row.key} id={`${list}-${index}`} role="option" aria-selected={index === at} className={className} onClick={() => choose(row)}>
      <span className="gs-pic" data-round={row.round ? "" : undefined}><Icon aria-hidden />{row.image ? <img src={row.image} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span>
      <span className="gs-text">{row.key === "ask" ? <><small>{row.note}</small><b dir="auto">{row.title}</b></> : <><b dir="auto"><Marked text={row.title} words={words} /></b>{row.note ? <small dir="auto"><Marked text={row.note} words={words} /></small> : null}</>}</span>
      <End aria-hidden />
    </div>;
  };
  let index = 0;
  const type = (next: string) => { setQuery(next); setActive(-1); };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/60" />
        <Dialog.Content className="gs" data-search aria-describedby={undefined}
          onOpenAutoFocus={(event) => { event.preventDefault(); before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; input.current?.focus(); }}
          onCloseAutoFocus={(event) => { event.preventDefault(); if (before.current?.isConnected) before.current.focus(); }}
          onEscapeKeyDown={(event) => { event.preventDefault(); event.stopPropagation(); close(); }}>
          <Dialog.Title className="sr-only">{searchLabel(lang)}</Dialog.Title>
          <div className="gs-top">
            <Dialog.Close aria-label={tx({ ru: "Закрыть поиск", en: "Close search", kk: "Іздеуді жабу" })} className="press gs-round"><ArrowLeft aria-hidden /></Dialog.Close>
            <div className="vv-field gs-field">
              <Search aria-hidden />
              <input ref={input} type="search" role="combobox" aria-label={searchLabel(lang)} aria-autocomplete="list" aria-expanded={all.length > 0} aria-controls={all.length ? list : undefined}
                aria-activedescendant={at >= 0 ? `${list}-${at}` : undefined} placeholder={tx({ ru: "Люди, чаты, файлы, музыка…", en: "People, chats, files, music…", kk: "Адамдар, чаттар, файлдар…" })}
                maxLength={120} spellCheck={false} autoComplete="off" enterKeyHint="search" value={query} onChange={(event) => type(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.nativeEvent.isComposing || !all.length) return;
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActive(at < 0 ? (event.key === "ArrowDown" ? 0 : all.length - 1) : (at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length); }
                  else if (event.key === "Enter") { event.preventDefault(); const row = all[at >= 0 ? at : 0]; if (at >= 0 && row) choose(row); else input.current?.blur(); }
                }} />
              {query ? <button type="button" className="press gs-round" aria-label={tx({ ru: "Стереть", en: "Clear", kk: "Өшіру" })} onClick={() => { type(""); input.current?.focus(); }}><X aria-hidden /></button> : null}
            </div>
          </div>
          {accountId ? <div className="gs-kinds" data-no-swipe role="group" aria-label={tx({ ru: "Где искать", en: "Where to look", kk: "Қайдан іздеу" })}>
            <button type="button" className="press" aria-pressed={!kind} onClick={() => setKind("")}>{tx({ ru: "Всё", en: "All", kk: "Бәрі" })}</button>
            {SEARCH_KINDS.map((id) => <button key={id} type="button" className="press" aria-pressed={kind === id} onClick={() => { setKind(kind === id ? "" : id); setActive(-1); }}>{tx(kindNames[id])}</button>)}
          </div> : null}
          <div className="gs-wait" aria-hidden>{waiting ? <i /> : null}</div>
          <div className="gs-list">
            {!trimmed ? <>
              {recent.length ? <section><h3>{tx({ ru: "Недавнее", en: "Recent", kk: "Соңғылары" })}<button type="button" className="press" onClick={() => { keepRecent(owner, []); setRecent([]); }}>{tx({ ru: "Очистить", en: "Clear", kk: "Тазалау" })}</button></h3>
                {recent.map((item) => <button key={item} type="button" className="gs-row" onClick={() => { type(item); input.current?.focus(); }}><span className="gs-pic"><History aria-hidden /></span><span className="gs-text"><b>{item}</b></span></button>)}</section> : null}
              <section><h3>{tx({ ru: "Перейти", en: "Go to", kk: "Өту" })}</h3><div className="gs-grid">{findPlaces("", lang, Boolean(accountId)).map((row) => { const Icon = placeIcons[row.icon] ?? Compass; return <button key={row.id} type="button" className="press" onClick={() => onPick({ path: row.path })}><span className="gs-pic"><Icon aria-hidden /></span>{row.title}</button>; })}</div></section>
              {accountId ? null : <p className="gs-note">{tx({ ru: "Войдите, чтобы искать по чатам, файлам и музыке.", en: "Sign in to search chats, files and music.", kk: "Чаттар, файлдар мен музыкадан іздеу үшін кіріңіз." })}</p>}
            </> : <>
              {turned ? <p className="gs-note">{tx({ ru: "Показано по запросу", en: "Showing results for", kk: "Сұрау бойынша көрсетілді" })} «{turned}»</p> : null}
              <div id={list} role="listbox" aria-label={searchLabel(lang)}>
                {blocks.map((block) => <section key={block.key} role="group" aria-label={block.title}><h3>{block.title}{block.full && block.kind ? <button type="button" className="press" onClick={() => { setKind(block.kind!); setActive(-1); }}>{tx({ ru: "Все", en: "All", kk: "Барлығы" })}</button> : null}</h3>{block.rows.map((row) => line(row, index++))}</section>)}
                {ask ? line(ask, index, "gs-row gs-ask") : null}
              </div>
            </>}
            <div role="status">{trimmed && !waiting && !rows.length ? <p className="gs-note">{shown?.failed ? tx({ ru: "Поиск не ответил. Проверьте связь и попробуйте ещё раз.", en: "The search did not answer. Check the connection and try again.", kk: "Іздеу жауап бермеді. Байланысты тексеріп, қайталап көріңіз." })
              : trimmed.length < 2 ? tx({ ru: "Введите ещё букву.", en: "Type one more letter.", kk: "Тағы бір әріп теріңіз." }) : tx({ ru: "Ничего не нашлось. Проверьте слово или выберите «Всё».", en: "Nothing found. Check the word or choose “All”.", kk: "Ештеңе табылмады. Сөзді тексеріңіз не «Бәрі» таңдаңыз." })}</p> : null}</div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
