import { useState } from "react";
import { useTx } from "@/lib/lang";
import { Search, SlidersHorizontal, Plus, X } from "lucide-react";
import { EMPTY_FEED_QUERY, type FeedQuery } from "@/lib/social/feed-query";
const COPY = {
  search: { ru: "Поиск по ленте", en: "Search the feed", kk: "Таспадан іздеу" },
  query: { ru: "Поиск или #тег", en: "Search or #tag", kk: "Іздеу немесе #тег" },
  write: { ru: "Написать пост", en: "Write a post", kk: "Жазба жазу" },
  sort: { ru: "Сортировка ленты", en: "Sort the feed", kk: "Таспаны сұрыптау" },
  newest: { ru: "Новые", en: "Latest", kk: "Жаңа" },
  popular: { ru: "Популярные", en: "Popular", kk: "Танымал" },
  discussed: { ru: "Обсуждаемые", en: "Most discussed", kk: "Көп талқыланған" },
  filters: { ru: "Фильтры ленты", en: "Feed filters", kk: "Таспа сүзгілері" },
  since: { ru: "С даты", en: "From date", kk: "Басталу күні" },
  until: { ru: "По дату", en: "Through date", kk: "Аяқталу күні" },
  minLikes: { ru: "Минимум лайков", en: "Minimum likes", kk: "Ұнатулардың ең аз саны" },
  noLimit: { ru: "Без ограничений", en: "No minimum", kk: "Шектеусіз" },
  order: { ru: "Порядок", en: "Order", kk: "Тәртіп" },
  postOrder: { ru: "Порядок записей", en: "Post order", kk: "Жазбалар реті" },
  sortNew: { ru: "Сначала новые", en: "Newest first", kk: "Алдымен жаңалары" },
  sortOld: { ru: "Сначала старые", en: "Oldest first", kk: "Алдымен ескілері" },
  sortLikes: { ru: "Больше лайков", en: "Most liked", kk: "Көп ұнатылған" },
  sortReplies: { ru: "Больше ответов", en: "Most replies", kk: "Жауабы көп" },
  likedOnly: { ru: "Мне понравилось", en: "Liked by me", kk: "Маған ұнағандар" },
  reset: { ru: "Сбросить всё", en: "Reset all", kk: "Бәрін тазарту" },
  refreshing: { ru: "Обновляем ленту…", en: "Refreshing the feed…", kk: "Таспа жаңартылуда…" },
};

export function FeedControls({
  value,
  onChange,
  onWrite,
  loading = false,
}: {
  value: FeedQuery;
  onChange: (value: FeedQuery) => void;
  onWrite: () => void;
  loading?: boolean;
}) {
  const translate = useTx();
  const copy = (key: keyof typeof COPY) => translate(COPY[key]);
  const [filters, setFilters] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const change = (patch: Partial<FeedQuery>) => onChange({ ...value, ...patch, offset: 0 });
  const active = Boolean(value.after || value.before || value.minLikes || value.likedOnly);
  function dates(a: string, b: string) {
    setFrom(a);
    setTo(b);
    const start = a ? new Date(a + "T00:00:00") : null;
    const end = b ? new Date(b + "T00:00:00") : null;
    if (end) end.setDate(end.getDate() + 1);
    if (start && end && start >= end) return;
    change({ after: start?.toISOString() || "", before: end?.toISOString() || "" });
  }
  return (
    <div className="feed-controls mx-auto w-full max-w-3xl space-y-2 p-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <label className="vv-field flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-line bg-elev px-3">
          <Search className="size-4 shrink-0 text-muted" />
          <input
            type="search"
            aria-label={copy("search")}
            placeholder={copy("query")}
            value={value.query}
            onChange={(e) => change({ query: e.target.value })}
            className="h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-faint"
          />
        </label>
        <button
          id="feed-write"
          data-circle-feed-write
          type="button"
          onClick={onWrite}
          className="press inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl bg-accent px-3 font-medium text-accent-fg sm:px-4"
          aria-label={copy("write")}
          aria-haspopup="dialog"
        >
          <Plus className="size-5" />
          <span className="hidden sm:inline">{copy("write")}</span>
        </button>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" aria-label={copy("sort")}>
          {(
            [
              ["newest", copy("newest")],
              ["likes", copy("popular")],
              ["replies", copy("discussed")],
            ] as const
          ).map(([sort, label]) => (
            <button
              type="button"
              key={sort}
              aria-pressed={value.sort === sort}
              onClick={() => change({ sort })}
              className={`press min-h-10 shrink-0 rounded-full px-3 text-xs sm:text-sm ${value.sort === sort ? "bg-subtle text-fg" : "text-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setFilters(!filters)}
          aria-expanded={filters}
          aria-controls="feed-filter-panel"
          aria-label={copy("filters")}
          className={`press inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-2 text-sm ${active ? "text-accent" : "text-muted"}`}
        >
          <SlidersHorizontal className="size-4" />
          {active ? <span className="size-1.5 rounded-full bg-accent" /> : null}
        </button>
      </div>
      {filters ? (
        <div id="feed-filter-panel" className="rounded-2xl border border-line bg-elev p-3">
          <div className="grid min-w-0 grid-cols-2 gap-3">
            <label className="min-w-0 text-xs text-muted">
              {copy("since")}
              <input
                aria-label={copy("since")}
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => dates(e.target.value, to)}
                className="field mt-1 block min-w-0 w-full max-w-full text-sm"
              />
            </label>
            <label className="min-w-0 text-xs text-muted">
              {copy("until")}
              <input
                aria-label={copy("until")}
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => dates(from, e.target.value)}
                className="field mt-1 block min-w-0 w-full max-w-full text-sm"
              />
            </label>
            <label className="text-xs text-muted">
              {copy("minLikes")}
              <select
                aria-label={copy("minLikes")}
                value={value.minLikes}
                onChange={(e) => change({ minLikes: Number(e.target.value) })}
                className="field mt-1 text-sm"
              >
                {[0, 1, 5, 10, 25, 100].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? copy("noLimit") : n + "+"}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-muted">
              {copy("order")}
              <select
                aria-label={copy("postOrder")}
                value={value.sort}
                onChange={(e) => change({ sort: e.target.value as FeedQuery["sort"] })}
                className="field mt-1 text-sm"
              >
                <option value="newest">{copy("sortNew")}</option>
                <option value="oldest">{copy("sortOld")}</option>
                <option value="likes">{copy("sortLikes")}</option>
                <option value="replies">{copy("sortReplies")}</option>
              </select>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={value.likedOnly}
                onChange={(e) => change({ likedOnly: e.target.checked })}
              />
              {copy("likedOnly")}
            </label>
            <button
              type="button"
              onClick={() => {
                setFrom("");
                setTo("");
                onChange({ ...EMPTY_FEED_QUERY });
              }}
              className="press inline-flex min-h-11 items-center gap-1 px-2 text-xs text-muted"
            >
              <X className="size-3.5" />
              {copy("reset")}
            </button>
          </div>
        </div>
      ) : null}
      {loading ? (
        <p role="status" className="text-xs text-muted">
          {copy("refreshing")}
        </p>
      ) : null}
    </div>
  );
}
