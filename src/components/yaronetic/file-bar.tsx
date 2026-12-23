import { ArrowDown, ArrowUp } from "lucide-react";
import type { SortDir, SortKey } from "@/lib/files/order";
import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

const KEYS = [
  { key: "date", label: { ru: "Дата", en: "Date", kk: "Күні" }, asc: { ru: "Сначала старые", en: "Oldest first", kk: "Алдымен ескілері" }, desc: { ru: "Сначала новые", en: "Newest first", kk: "Алдымен жаңалары" } },
  { key: "size", label: { ru: "Размер", en: "Size", kk: "Көлемі" }, asc: { ru: "Сначала маленькие", en: "Smallest first", kk: "Алдымен кішілері" }, desc: { ru: "Сначала большие", en: "Largest first", kk: "Алдымен үлкендері" } },
  { key: "ext", label: { ru: "Тип", en: "Type", kk: "Түрі" }, asc: { ru: "А — Я", en: "A – Z", kk: "А — Я" }, desc: { ru: "Я — А", en: "Z – A", kk: "Я — А" } },
  { key: "name", label: { ru: "Имя", en: "Name", kk: "Атауы" }, asc: { ru: "А — Я", en: "A – Z", kk: "А — Я" }, desc: { ru: "Я — А", en: "Z – A", kk: "Я — А" } },
] as const satisfies readonly { key: SortKey; label: object; asc: object; desc: object }[];

export function FileBar({
  query,
  sort,
  dir,
  onQuery,
  onSort,
  onDir,
}: {
  query: string;
  sort: SortKey;
  dir: SortDir;
  onQuery: (value: string) => void;
  onSort: (value: SortKey) => void;
  onDir: () => void;
}) {
  const tx = useTx();
  const find = tx({ ru: "Найти файл", en: "Find a file", kk: "Файл іздеу" });
  const current = KEYS.find((item) => item.key === sort) ?? KEYS[0];
  return (
    <div className="relative z-[2] mt-3">
      <input
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        type="search"
        placeholder={find}
        className="field h-11 w-full rounded-xl text-sm"
        aria-label={find}
      />
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {KEYS.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={sort === item.key}
            className={cn("press min-h-10 shrink-0 rounded-full px-3 text-xs whitespace-nowrap", sort === item.key ? "bg-accent text-accent-fg" : "border border-line text-muted")}
            onClick={() => onSort(item.key)}
          >
            {tx(item.label)}
          </button>
        ))}
        <button type="button" className="press inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border border-line px-3 text-xs whitespace-nowrap text-muted" onClick={onDir}>
          {dir === "asc" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}
          {tx(current[dir])}
        </button>
      </div>
    </div>
  );
}
