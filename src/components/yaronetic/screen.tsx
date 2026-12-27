import { useEffect, useRef, useState, type FormEvent } from "react";
import { Maximize2, Play, Trash2, X } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { toast } from "sonner";
import { useTx } from "@/lib/lang";
import { clearJump, readJump } from "@/lib/jump";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { AdminActionDialog } from "./admin-action-dialog";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { getAccess } from "@/lib/social/admin";
import { useCircleNest } from "@/lib/circle-history";
import { frameClass, stageClass, useClipFrame } from "@/components/yaronetic/screen-frame";
import { addScreenVideo, listOlderScreen, listScreen, removeScreenVideo, type ScreenVideo } from "@/lib/screen/service";

const LABEL = { youtube: "YouTube", rutube: "Rutube", vk: "VK" } as const;

export function Screen() {
  const tx = useTx();
  const [retry, setRetry] = useState(0);
  const [listError, setListError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [cursor, setCursor] = useState<{ id: string; createdAt: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<ScreenVideo | null>(null);
  const lock = useRef(false);
  const [rows, setRows] = useState<ScreenVideo[] | null>(null);
  const [admin, setAdmin] = useState(false);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [watch, setWatch] = useState<ScreenVideo | null>(null);
  useCircleNest(Boolean(watch), () => setWatch(null));
  useEffect(() => {
    if (!watch) return;
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false }));
    };
  }, [watch]);

  useEffect(() => {
    let dead = false;
    void listScreen()
      .then((next) => {
        if (dead) return;
        setRows(next);
        setCursor(next.length === 80 ? next.at(-1) ?? null : null);
      })
      .catch(() => {
        if (!dead) setListError(true);
      });
    void getAccess()
      .then((access) => {
        if (!dead) setAdmin(access.role === "admin");
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [retry]);
  // A film found by the search, or a link to it.
  useEffect(() => {
    if (!rows) return;
    const take = () => {
      const jump = readJump(), id = jump?.video ?? new URLSearchParams(window.location.search).get("video");
      if (jump?.video) clearJump();
      const video = id && rows.find((row) => row.id === id);
      if (video) setWatch(video);
    };
    take();
    window.addEventListener("vvvion-jump", take);
    return () => window.removeEventListener("vvvion-jump", take);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the shelf is known
  }, [rows !== null]);

  async function loadOlder() {
    if (!admin || !cursor || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMoreError(false);
    try {
      const next = await listOlderScreen({ data: { id: cursor.id, createdAt: cursor.createdAt } });
      setRows((current) => {
        const known = new Set((current ?? []).map((row) => row.id));
        return [...(current ?? []), ...next.rows.filter((row) => !known.has(row.id))];
      });
      setCursor(next.hasMore ? next.rows.at(-1) ?? null : null);
    } catch {
      setMoreError(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (lock.current || !url.trim() || !rows) return;
    lock.current = true;
    setBusy(true);
    try {
      const saved = await addScreenVideo({ data: { url } });
      setRows((current) => [saved, ...(current ?? []).filter((item) => item.id !== saved.id)]);
      setUrl("");
      setWatch(saved);
      toast("Ролик на полке");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ролик не добавился");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await removeScreenVideo({ data: id });
      setRows((current) => current?.filter((item) => item.id !== id) ?? []);
      if (watch?.id === id) setWatch(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось убрать");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-4 pt-3">
        <h3 className="font-serif text-xl leading-tight font-bold tracking-tight">Смотрельня</h3>
        <p className="mt-0.5 text-xs text-muted">YouTube, Rutube и VK · здесь или на весь экран</p>
        {admin ? (
          <form className="mt-3 flex gap-2" onSubmit={(event) => void add(event)}>
            <input
              className="field"
              value={url}
              placeholder="Ссылка на ролик"
              onChange={(event) => setUrl(event.target.value)}
            />
            <button type="submit" disabled={busy || !url.trim() || !rows} className="press h-11 shrink-0 rounded-2xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40">
              Добавить
            </button>
          </form>
        ) : null}
      </div>
      {rows === null && !listError ? (
        <PageLoader fill />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-10">
          {listError ? (
            <SectionUnavailable retry={() => { setListError(false); setRetry((n) => n + 1); }} />
          ) : null}
          {rows && rows.length === 0 ? <p className="text-sm text-faint">Пока нет роликов.</p> : null}
          <ul className="grid gap-3 sm:grid-cols-2">
            {(rows ?? []).map((video) => (
              <Thumb key={video.id} video={video} admin={admin} busy={busy} onOpen={() => setWatch(video)} onRemove={() => setConfirmRemove(video)} />
            ))}
          </ul>
          {admin && cursor ? (
            <div className="mt-4 text-center">
              {moreError ? <p className="mb-2 text-sm text-muted" role="alert">
                {tx({ ru: "Старые ролики не загрузились.", en: "Could not load older videos.", kk: "Ескі бейнелер жүктелмеді." })}
              </p> : null}
              <button type="button" disabled={busy} onClick={() => void loadOlder()}
                className="press min-h-11 rounded-xl border border-line px-4 text-sm disabled:opacity-50">
                {moreError
                  ? tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })
                  : tx({ ru: "Показать более ранние ролики", en: "Show older videos", kk: "Бұрынғы бейнелерді көрсету" })}
              </button>
            </div>
          ) : null}
        </div>
      )}
      {confirmRemove ? (
        <AdminActionDialog danger title={tx({ ru: "Убрать ролик с полки?", en: "Remove this video?", kk: "Бейнені сөресінен алып тастау керек пе?" })}
          confirmLabel={tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}
          onCancel={() => setConfirmRemove(null)} onConfirm={() => { const { id } = confirmRemove; setConfirmRemove(null); void remove(id); }}>
          {confirmRemove.title}
        </AdminActionDialog>
      ) : null}
      {watch ? <Player video={watch} onClose={() => setWatch(null)} /> : null}
    </div>
  );
}

function Thumb({
  video,
  admin,
  busy,
  onOpen,
  onRemove,
}: {
  video: ScreenVideo;
  admin: boolean;
  busy: boolean;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const [bad, setBad] = useState(false);
  const frame = useClipFrame(video.thumb, video.embedUrl, video.provider);
  return (
    <li className="overflow-hidden rounded-[1.25rem] border border-line bg-elev">
      <button type="button" className="relative block w-full text-left" onClick={onOpen}>
        {frame.src && !bad ? (
          <span className={frameClass(frame.tall)}>
            <img
              src={frame.src}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setBad(true)}
              onLoad={frame.onLoad}
              className="h-full w-full object-cover"
            />
          </span>
        ) : (
          <span className="grid aspect-video w-full place-items-center bg-subtle font-serif text-2xl text-muted">{LABEL[video.provider]}</span>
        )}
        <span className="lz-play" aria-hidden="true"><Play /></span>
      </button>
      <div className="flex items-start gap-2 p-3">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm leading-snug font-medium">{video.title}</p>
          <span className="mt-1.5 inline-flex rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-accent">{LABEL[video.provider]}</span>
        </div>
        {admin ? (
          <button type="button" className="press grid size-8 shrink-0 place-items-center rounded-lg text-muted" aria-label="Убрать ролик" disabled={busy} onClick={onRemove}>
            <Trash2 className="size-3.5" />
          </button>
        ) : null}
      </div>
    </li>
  );
}

function Player({ video, onClose }: { video: ScreenVideo; onClose: () => void }) {
  const frameBox = useRef<HTMLDivElement>(null);
  const poster = useClipFrame(video.thumb, video.embedUrl, video.provider);
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black/80 p-3" role="dialog" aria-modal="true" aria-label={video.title}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <BackButton onClick={onClose} label="Назад" className="text-white" />
        <div className="flex items-center gap-2">
        <button
          type="button"
          className="press inline-flex h-11 items-center gap-1.5 rounded-2xl bg-elev px-3 text-sm"
          onClick={() => {
            const node = frameBox.current;
            if (!node) return;
            if (document.fullscreenElement) void document.exitFullscreen();
            else void node.requestFullscreen().catch(() => undefined);
          }}
        >
          <Maximize2 className="size-4" />
          На весь экран
        </button>
        <button type="button" className="press hidden h-11 items-center gap-1.5 rounded-2xl border border-line bg-elev px-3 text-sm md:inline-flex" onClick={onClose}>
          <X className="size-4" />
          Закрыть
        </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div ref={frameBox} className={stageClass(poster.tall)}>
          <iframe
            title={video.title}
            src={video.embedUrl}
            className="absolute inset-0 h-full w-full"
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      </div>
    </div>
  );
}
