import { useEffect, useState, type FormEvent } from "react";
import { Bookmark, BookmarkCheck, ChevronLeft, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useTx } from "@/lib/lang";
import { loadError } from "@/lib/load-error";
import { NEWS_COUNTRIES, NEWS_TOPICS, type NewsCode, type NewsItem, type NewsTopic } from "@/lib/news/parse";
import { loadNews } from "@/lib/news/service";

const NEWS_KEY = "vvvion.newsCountries", KEPT_KEY = "vvvion.newsKept";
type Words = { ru: string; en: string; kk: string };
const COUNTRY: Record<NewsCode, Words> = {
  KZ: { ru: "Казахстан", en: "Kazakhstan", kk: "Қазақстан" }, RU: { ru: "Россия", en: "Russia", kk: "Ресей" }, UZ: { ru: "Узбекистан", en: "Uzbekistan", kk: "Өзбекстан" },
  KG: { ru: "Кыргызстан", en: "Kyrgyzstan", kk: "Қырғызстан" }, BY: { ru: "Беларусь", en: "Belarus", kk: "Беларусь" },
};
const TOPIC: Record<NewsTopic, Words> = {
  main: { ru: "Главное", en: "Top", kk: "Басты" }, economy: { ru: "Экономика", en: "Economy", kk: "Экономика" }, tech: { ru: "Технологии", en: "Tech", kk: "Технология" }, science: { ru: "Наука", en: "Science", kk: "Ғылым" },
  sport: { ru: "Спорт", en: "Sport", kk: "Спорт" }, culture: { ru: "Культура", en: "Culture", kk: "Мәдениет" }, auto: { ru: "Авто", en: "Cars", kk: "Авто" },
};
function readCountries(): NewsCode[] {
  try { const raw = (localStorage.getItem(NEWS_KEY) ?? "").split(","); const picked = NEWS_COUNTRIES.filter((code) => raw.includes(code)); return picked.length ? picked : [...NEWS_COUNTRIES]; } catch { return [...NEWS_COUNTRIES]; }
}
function readKept(): NewsItem[] {
  try { const rows = JSON.parse(localStorage.getItem(KEPT_KEY) ?? "[]") as NewsItem[]; return Array.isArray(rows) ? rows.filter((row) => typeof row?.url === "string" && /^https?:/.test(row.url)) : []; } catch { return []; }
}
const save = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

export function News({ onBack }: { onBack: () => void }) {
  const tx = useTx();
  const locale = tx({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" });
  const [countries, setCountries] = useState<NewsCode[] | null>(null);
  const [topic, setTopic] = useState<NewsTopic | "kept">("main");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [found, setItems] = useState<NewsItem[] | null>(null);
  const [kept, setKept] = useState<NewsItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setCountries(readCountries()); setKept(readKept()); }, []);
  useEffect(() => {
    if (!countries || topic === "kept") return;
    let cancelled = false;
    setItems(null); setError(null);
    void loadNews({ data: { countries, topic, query } }).then((rows) => { if (!cancelled) setItems(rows); }, (err: unknown) => {
      if (cancelled) return;
      setItems([]);
      setError(loadError(err instanceof Error ? err.message : "", tx({ ru: "Новости сейчас не открылись", en: "The news did not open", kk: "Жаңалық ашылмады" })));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The language does not change what is asked.
  }, [countries, topic, query, refresh]);
  const items = topic === "kept" ? kept : found;

  function toggle(code: NewsCode) {
    if (!countries) return;
    const has = countries.includes(code);
    if (has && countries.length === 1) { toast(tx({ ru: "Нужна хотя бы одна страна", en: "Keep at least one country", kk: "Кемінде бір ел керек" })); return; }
    const next = NEWS_COUNTRIES.filter((item) => (item === code ? !has : countries.includes(item)));
    save(NEWS_KEY, next.join(",")); setCountries(next);
  }
  function keep(item: NewsItem) {
    const next = kept.some((row) => row.url === item.url) ? kept.filter((row) => row.url !== item.url) : [item, ...kept].slice(0, 100);
    save(KEPT_KEY, JSON.stringify(next)); setKept(next);
  }
  const chip = (on: boolean) => `press min-h-10 shrink-0 rounded-full px-3.5 text-sm ${on ? "bg-accent font-medium text-accent-fg" : "border border-line text-muted"}`;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <button type="button" className="press inline-flex h-11 items-center gap-1 rounded-xl px-2 text-sm text-muted" onClick={onBack}><ChevronLeft className="size-4" />{tx({ ru: "Сервисы", en: "Services", kk: "Сервистер" })}</button>
        <h3 className="flex-1 text-xl font-semibold">{tx({ ru: "Новости", en: "News", kk: "Жаңалықтар" })}</h3>
        <button type="button" aria-label={tx({ ru: "Обновить новости", en: "Refresh news", kk: "Жаңалықтарды жаңарту" })} className="press grid size-11 place-items-center rounded-xl text-muted" disabled={items === null || topic === "kept"} onClick={() => setRefresh((n) => n + 1)}><RefreshCw className={`size-4 ${items === null ? "animate-spin" : ""}`} /></button>
      </div>
      <div className="grid gap-2 px-4 pt-2">
        <form role="search" className="relative" onSubmit={(event: FormEvent) => { event.preventDefault(); if (topic === "kept") setTopic("main"); setQuery(draft.trim()); }}>
          <Search className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input className="field field-search" value={draft} maxLength={80} enterKeyHint="search" onChange={(event) => setDraft(event.target.value)} placeholder={tx({ ru: "Найти в новостях", en: "Search the news", kk: "Жаңалықтардан іздеу" })} aria-label={tx({ ru: "Найти в новостях", en: "Search the news", kk: "Жаңалықтардан іздеу" })} />
          {draft || query ? <button type="button" className="press absolute end-0 top-0 grid size-11 place-items-center text-muted" aria-label={tx({ ru: "Очистить поиск", en: "Clear the search", kk: "Іздеуді тазалау" })} onClick={() => { setDraft(""); setQuery(""); }}><X className="size-4" /></button> : null}
        </form>
        {query ? null : <div className="flex gap-2 overflow-x-auto pb-0.5">
          {NEWS_TOPICS.map((id) => <button key={id} type="button" aria-pressed={topic === id} className={chip(topic === id)} onClick={() => setTopic(id)}>{tx(TOPIC[id])}</button>)}
          <button type="button" aria-pressed={topic === "kept"} className={chip(topic === "kept")} onClick={() => setTopic("kept")}>{tx({ ru: "Сохранённые", en: "Saved", kk: "Сақталған" })}</button>
        </div>}
        {topic === "kept" || query ? null : <div className="flex gap-1 overflow-x-auto pb-1">{NEWS_COUNTRIES.map((code) => { const on = countries?.includes(code) ?? false; return <button key={code} type="button" aria-pressed={on} className={`press min-h-10 shrink-0 rounded-xl px-3 text-sm ${on ? "bg-subtle font-medium text-fg" : "text-faint"}`} onClick={() => toggle(code)}>{tx(COUNTRY[code])}</button>; })}</div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {items === null ? <PageLoader fill label={tx({ ru: "Загружаем новости", en: "Loading news", kk: "Жаңалықтар жүктелуде" })} />
          : error && topic !== "kept" ? <div><p className="text-sm text-danger"><FriendlyErrorText error={error} /></p><button type="button" className="press mt-3 min-h-11 rounded-xl border border-line px-3 text-sm" onClick={() => setRefresh((n) => n + 1)}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button></div>
            : items.length === 0 ? <p className="py-10 text-center text-sm text-muted">{topic === "kept" ? tx({ ru: "Нажмите закладку у новости, и она останется здесь.", en: "Tap the bookmark on a story and it stays here.", kk: "Жаңалықтағы бетбелгіні басыңыз, ол осында қалады." }) : query ? tx({ ru: "По этому запросу за неделю ничего нет.", en: "Nothing on this for the last week.", kk: "Бұл сұрау бойынша апта ішінде ештеңе жоқ." }) : tx({ ru: "По этой теме пока тихо.", en: "Quiet on this topic.", kk: "Бұл тақырып бойынша тыныш." })}</p>
              : <ul className="grid gap-3 lg:grid-cols-2">{items.map((item, index) => {
                const lead = index === 0 && Boolean(item.image), on = kept.some((row) => row.url === item.url), at = new Date(item.publishedAt);
                return <li key={item.id} className={`relative overflow-hidden rounded-[1.4rem] border border-line bg-elev ${lead ? "lg:col-span-2" : ""}`}>
                  <a href={item.url} target="_blank" rel="noopener noreferrer" className={lead ? "press block" : "press flex min-h-24"}>
                    <Picture item={item} lead={lead} />
                    <span className={lead ? "block p-4 pe-14" : "min-w-0 flex-1 p-3.5 pe-12"}>
                      <span className="flex flex-wrap gap-x-2 text-xs text-muted"><span className="font-medium">{item.source}</span>{Number.isNaN(at.getTime()) ? null : <time className="tabular-nums" dateTime={item.publishedAt}>{at.toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>}</span>
                      <span className={`mt-1 block font-semibold text-pretty ${lead ? "text-xl leading-snug" : "leading-snug"}`}>{item.title}</span>
                      {item.description ? <span className="mt-1 line-clamp-2 block text-sm text-muted">{item.description}</span> : null}
                    </span>
                  </a>
                  <button type="button" aria-pressed={on} aria-label={on ? tx({ ru: "Убрать из сохранённых", en: "Remove from saved", kk: "Сақталғаннан алып тастау" }) : tx({ ru: "Сохранить новость", en: "Save the story", kk: "Жаңалықты сақтау" })} className={`press absolute end-0 bottom-0 grid size-11 place-items-center ${on ? "text-accent" : "text-faint"}`} onClick={() => keep(item)}>{on ? <BookmarkCheck className="size-5" /> : <Bookmark className="size-5" />}</button>
                </li>;
              })}</ul>}
      </div>
    </div>
  );
}

function Picture({ item, lead }: { item: NewsItem; lead: boolean }) {
  const [failed, setFailed] = useState(false);
  return !item.image || failed ? null : <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={lead ? "aspect-[2/1] max-h-64 w-full object-cover" : "m-3 me-0 size-20 shrink-0 rounded-xl object-cover"} />;
}
