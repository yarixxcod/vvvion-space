import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpRight, Bot, FlaskConical, MessageCircle, Search, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { pushBackLayer } from "@/lib/app-back";
import { ui } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import type { ServiceView } from "@/lib/service-view";
import type { CircleTab } from "@/lib/places";
import { globalCircleSearch } from "@/lib/social/global-search";
import type { CircleSearchHit } from "@/lib/social/global-search.server";
import { sectionIcons } from "./section-icons";

const strings = {
  en: { title: "Search VVVion", hint: "Sections, AI chats and recent Circle messages", section: "Section", ai: "AI chat", room: "Circle chat", no: "Nothing found.", searching: "Searching Circle…", error: "Circle search is unavailable. Local results are still shown.", close: "Close search" },
  ru: { title: "Поиск по VVVion", hint: "Разделы, ИИ-чаты и недавние сообщения Круга", section: "Раздел", ai: "ИИ-чат", room: "Чат Круга", no: "Ничего не найдено.", searching: "Ищем в Круге…", error: "Поиск по Кругу недоступен. Локальные результаты по-прежнему видны.", close: "Закрыть поиск" },
  kk: { title: "VVVion бойынша іздеу", hint: "Бөлімдер, ЖИ чаттары және Шеңбердің соңғы хабарлары", section: "Бөлім", ai: "ЖИ чаты", room: "Шеңбер чаты", no: "Ештеңе табылмады.", searching: "Шеңбер бойынша іздеу…", error: "Шеңбер бойынша іздеу қолжетімсіз. Жергілікті нәтижелер көрсетіледі.", close: "Іздеуді жабу" },
};

export function searchLabel(lang: keyof typeof strings, key: "title" | "ai" = "title") {
  return strings[lang][key];
}

export type SearchDestination = { place?: CircleTab; svc?: ServiceView; room?: string; chat?: string };
type Hit = { key: string; title: string; category: string; icon: LucideIcon; destination: SearchDestination; snippet?: string | null };

const sections = [
  ["chat", "messages"], ["feed", "feed"], ["play", "play"], ["services", "services"],
  ["disk", "disk"], ["bank", "bank"], ["shop", "shop"], ["apps", "apps"],
] as const;
const validId = (id: string) => /^[A-Za-z0-9_-]{8,80}$/.test(id);

export function GlobalSearch({ accountId, chats, close, onPick }: {
  accountId: string | null;
  chats: ReadonlyArray<{ id: string; title: string }>;
  close: () => void;
  onPick: (value: SearchDestination) => void;
}) {
  const lang = useLang();
  const s = strings[lang];
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [remote, setRemote] = useState<{ owner: string; query: string; hits: CircleSearchHit[]; error?: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const list = useId();
  const trimmed = query.trim();
  const normalized = trimmed.toLocaleLowerCase();
  const remoteCurrent = remote?.owner === accountId && remote?.query === trimmed ? remote : undefined;
  const waiting = Boolean(accountId && trimmed.length >= 2 && !remoteCurrent);
  useEffect(() => pushBackLayer(close), [close]);
  useEffect(() => {
    if (!accountId || trimmed.length < 2) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void globalCircleSearch({ data: trimmed }).then((hits) => {
        if (current) setRemote({ owner: accountId, query: trimmed, hits });
      }, () => {
        if (current) setRemote({ owner: accountId, query: trimmed, hits: [], error: true });
      });
    }, 250);
    return () => { current = false; window.clearTimeout(timer); };
  }, [accountId, trimmed]);

  const benchTerms = lang === "ru" ? "ai bench сравнение моделей бенчмарки тесты" : lang === "kk" ? "ai bench үлгілерді салыстыру сынақтар" : "ai bench model comparison benchmarks";
  const hits: Hit[] = [
    ...(accountId && normalized && benchTerms.includes(normalized) ? [{ key: "service-bench", title: "AI Bench", category: ui(lang, "services"), icon: FlaskConical, destination: { place: "services" as const, svc: "bench" as const } }] : []),
    ...sections.filter(([tab]) => accountId || tab === "apps")
      .map(([place, label]) => ({ key: "section-" + place, title: ui(lang, label), category: s.section, icon: sectionIcons[place], destination: { place } }))
      .filter(({ title }) => title.toLocaleLowerCase().includes(normalized)),
    ...(s.ai.toLocaleLowerCase().includes(normalized) ? [{ key: "section-ai", title: s.ai, category: s.section, icon: Bot, destination: {} }] : []),
    ...(trimmed ? chats.filter((chat) => validId(chat.id) && chat.title.toLocaleLowerCase().includes(normalized)).slice(0, 6)
      .map((chat) => ({ key: "ai-" + chat.id, title: chat.title, category: s.ai, icon: Bot, destination: { chat: chat.id } })) : []),
    ...(remoteCurrent?.hits ?? []).filter((hit) => validId(hit.roomId))
      .map((hit) => ({ key: "room-" + hit.roomId, title: hit.title || s.room, category: s.room, icon: MessageCircle, destination: { place: "chat" as const, room: hit.roomId }, snippet: hit.snippet })),
  ];
  const activeIndex = hits.length ? Math.min(Math.max(0, active), hits.length - 1) : -1;
  useEffect(() => {
    if (active >= 0 && activeIndex >= 0) document.getElementById(list + "-" + activeIndex)?.scrollIntoView({ block: "nearest" });
  }, [active, activeIndex, list]);

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/60" />
        <Dialog.Content
          className="fixed inset-x-3 top-[max(1rem,env(safe-area-inset-top))] z-[121] mx-auto flex max-h-[75dvh] max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-elev p-3 text-fg shadow-xl sm:top-[12vh]"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            previouslyFocused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            input.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (previouslyFocused.current?.isConnected) previouslyFocused.current.focus();
          }}
          onEscapeKeyDown={(event) => { event.preventDefault(); event.stopPropagation(); close(); }}
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-base font-semibold">{s.title}</Dialog.Title>
            <Dialog.Close aria-label={s.close} className="press grid size-11 shrink-0 place-items-center rounded-xl hover:bg-subtle"><X className="size-4" aria-hidden="true" /></Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{accountId ? s.hint : `${s.section}, ${s.ai}`}</Dialog.Description>
          <div className="vv-field flex items-center gap-2 rounded-xl border border-line px-3">
            <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
            <input ref={input} type="search" role="combobox" aria-label={s.title} aria-autocomplete="list"
              aria-expanded={hits.length > 0} aria-controls={hits.length > 0 ? list : undefined}
              aria-activedescendant={activeIndex >= 0 ? list + "-" + activeIndex : undefined}
              className="min-h-11 w-full min-w-0 bg-transparent text-base outline-none"
              maxLength={120} spellCheck={false} enterKeyHint="search" value={query}
              onChange={(event) => { const next = event.target.value; if (next.trim() !== trimmed) setRemote(undefined); setQuery(next); setActive(-1); }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.nativeEvent.isComposing || !hits.length) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive(active < 0 ? (event.key === "ArrowDown" ? 0 : hits.length - 1) : (activeIndex + (event.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
                } else if (event.key === "Enter" && activeIndex >= 0) {
                  event.preventDefault();
                  onPick(hits[activeIndex]!.destination);
                }
              }} />
          </div>
          {hits.length > 0 ? <ul id={list} role="listbox" aria-label={s.title} className="mt-2 min-h-0 overflow-y-auto overscroll-contain">
            {hits.map((hit, index) => <li key={hit.key} id={list + "-" + index} role="option" aria-selected={index === activeIndex}
              onClick={() => onPick(hit.destination)}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 hover:bg-subtle ${index === activeIndex ? "bg-subtle" : ""}`}>
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-bg text-muted" aria-hidden="true"><hit.icon className="size-4" /></span>
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block truncate text-xs text-muted">{hit.category}</span>
                <span className="block truncate text-sm font-semibold">{hit.title}</span>
                {hit.snippet ? <span className="block truncate text-xs text-muted" dir="auto">{hit.snippet}</span> : null}
              </span><ArrowUpRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
            </li>)}
          </ul> : null}
          <div role="status" className="text-sm text-muted">
            {waiting || remoteCurrent?.error || !hits.length ? <p className="px-2 py-2">{waiting ? s.searching : remoteCurrent?.error ? s.error : s.no}</p> : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
