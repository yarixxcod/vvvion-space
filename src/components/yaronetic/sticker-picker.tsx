import { useEffect, useState } from "react";
import { Clock, Plus, Search, X } from "lucide-react";
import { NewPack, OwnPack, useStickerPacks } from "./sticker-packs";
import {
  STICKER_PACKS,
  isKnownSticker,
  isOwnSticker,
  stickerGlyph,
  stickerLabel,
  stickerUrl,
} from "@/lib/stickers";

export function StickerImage({
  code,
  className = "size-32",
}: {
  code: string;
  className?: string;
}) {
  const src = stickerUrl(code);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const glyph = stickerGlyph(code);
  if (glyph) {
    return (
      <svg viewBox="0 0 100 100" role="img" aria-label={stickerLabel(code)} className={`sticker-art inline-block shrink-0 ${className}`}>
        <text x="50" y="54" fontSize="76" textAnchor="middle" dominantBaseline="central">{glyph}</text>
      </svg>
    );
  }
  if (!src || failed) {
    return <span className={`${className} inline-grid place-items-center rounded-2xl border border-line bg-subtle p-2 text-center text-xs text-fg`}>{stickerLabel(code)}</span>;
  }
  return (
    <img
      src={src}
      alt={stickerLabel(code)}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={`sticker-art inline-block shrink-0 object-contain ${className}`}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}
export function StickerPicker({
  onPick,
  onClose,
  disabled = false,
  ai = false,
}: {
  onPick: (code: string) => void;
  onClose?: () => void;
  disabled?: boolean;
  ai?: boolean;
}) {
  const [pack, setPack] = useState<string>("cosmo");
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem("vvvion.stickers.recent") || "[]");
      return Array.isArray(v)
        ? v.filter((c) => typeof c === "string" && !stickerGlyph(c) && (isKnownSticker(c) || (!ai && isOwnSticker(c)))).slice(0, 20)
        : [];
    } catch {
      return [];
    }
  });
  const [replies, setReplies] = useState(() => {
    try {
      return localStorage.getItem("vvvion.stickers.replies") !== "0";
    } catch {
      return true;
    }
  });
  function remember(code: string) {
    const next = [code, ...recent.filter((c) => c !== code)].slice(0, 20);
    setRecent(next);
    try { localStorage.setItem("vvvion.stickers.recent", JSON.stringify(next)); } catch { /* private mode */ }
  }
  // The models know only the built-in stickers, so own packs are for people.
  const { packs: own, put } = useStickerPacks(!ai);
  const mine = own?.find((item) => item.id === pack) ?? null;
  const codes = query.trim()
    ? STICKER_PACKS.flatMap((p) => [...p.codes]).filter((c) =>
        stickerLabel(c).toLocaleLowerCase("ru").includes(query.trim().toLocaleLowerCase("ru")),
      )
    : pack === "recent"
      ? recent
      : STICKER_PACKS.find((p) => p.id === pack)?.codes || [];
  return (
    <section
      className="sticker-picker w-full min-w-0 rounded-2xl border border-line bg-elev p-2 text-fg"
      aria-label="Выбор стикера"
    >
      <div className="flex items-center gap-2">
        <label className="vv-field flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-subtle px-3">
          <Search className="size-4 shrink-0 text-muted" />
          <input
            aria-label="Найти стикер"
            placeholder="Кот, кофе, любовь…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-11 min-w-0 w-full bg-transparent text-sm outline-none"
          />
        </label>
        {onClose ? (
          <button
            type="button"
            className="press grid size-11 shrink-0 place-items-center rounded-xl"
            aria-label="Закрыть стикеры"
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="mt-2 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Наборы стикеров">
        {ai ? null : <button type="button" aria-pressed={pack === "new" && !query} aria-label="Новый набор стикеров" title="Новый набор стикеров"
          className={`press grid min-h-11 min-w-11 shrink-0 sticky left-0 z-10 place-items-center rounded-full ${pack === "new" && !query ? "bg-accent text-accent-fg" : "bg-subtle text-fg"}`}
          onClick={() => { setPack("new"); setQuery(""); }}><Plus className="size-4" aria-hidden /></button>}
        {[{ id: "recent", label: "Недавние", face: "" }, ...(own ?? []).map((item) => ({ id: item.id, label: item.title, face: item.items[0]?.code ?? "" })), ...STICKER_PACKS.map((item) => ({ id: item.id as string, label: item.label, face: item.codes[0] ?? "" }))].map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={pack === p.id && !query}
            aria-label={p.label}
            title={p.label}
            className={`press grid size-11 shrink-0 place-items-center rounded-2xl ${pack === p.id && !query ? "bg-accent text-accent-fg" : "text-muted"}`}
            onClick={() => {
              setPack(p.id);
              setQuery("");
            }}
          >
            {p.id === "recent" ? <Clock className="size-5" aria-hidden /> : p.face ? <StickerImage code={p.face} className="pointer-events-none size-8" /> : <span className="truncate px-1 text-xs">{p.label.slice(0, 2)}</span>}
          </button>
        ))}
      </div>
      {!query && pack !== "new" ? <p className="px-2 pt-1.5 text-xs text-muted">{pack === "recent" ? "Недавние" : mine?.title ?? STICKER_PACKS.find((item) => item.id === pack)?.label}</p> : null}
      {pack === "winter" && !query && ai ? <p className="px-2 pt-2 text-xs leading-relaxed text-muted">ИИ использует этот набор с 15 декабря по 10 января. В другое время — только по вашей просьбе. Вы можете отправлять его круглый год.</p> : null}
      {pack === "new" && !query ? <NewPack onMade={(next) => { put(next); setPack(next.id); }} /> : mine && !query ? (
        <OwnPack key={mine.id} pack={mine} disabled={disabled} onPack={put} onGone={() => { put(mine, true); setPack("recent"); }}
          onPick={(code) => { remember(code); onPick(code); }} />
      ) : <>
      <div className="mt-1 grid max-h-52 grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-1 overflow-y-auto overscroll-contain">
        {codes.map((code) => (
          <button
            key={code}
            type="button"
            disabled={disabled}
            aria-label={`Отправить стикер: ${stickerLabel(code)}`}
            title={stickerLabel(code)}
            className="press grid aspect-square min-w-0 place-items-center rounded-xl hover:bg-subtle disabled:opacity-40"
            onClick={() => {
              remember(code);
              onPick(code);
            }}
          >
            <StickerImage code={code} className="size-16 max-w-full" />
          </button>
        ))}
      </div>
      {!codes.length ? (
        <p role="status" className="p-4 text-center text-sm text-muted">
          {query ? "Стикеры не найдены" : "Здесь появятся отправленные стикеры"}
        </p>
      ) : null}
      </>}
      {ai ? (
        <label className="mt-2 flex min-h-11 items-center gap-2 border-t border-line pt-2 text-xs">
          <input
            type="checkbox"
            checked={replies}
            onChange={(e) => {
              setReplies(e.target.checked);
              try {
                localStorage.setItem("vvvion.stickers.replies", e.target.checked ? "1" : "0");
              } catch {
                /* private mode */
              }
            }}
          />
          Стикеры в ответах ИИ, когда уместно
        </label>
      ) : null}
    </section>
  );
}
