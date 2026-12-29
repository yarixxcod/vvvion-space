import { useEffect, useRef, useState, type FormEvent } from "react";
import { AudioLines, ChevronLeft, ClipboardPaste, Download, Film, Image as ImageIcon, Link, RotateCw, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { FileVideo } from "@/components/yaronetic/fit-video";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { getBearerToken } from "@/lib/auth/client";
import { useTx } from "@/lib/lang";
import { normalizeGrabUrl } from "@/lib/social/grab-options";
import type { GrabKind, GrabLook, GrabOption, GrabTask } from "@/lib/social/grab-tool";
import { CLIP_NAMES } from "@/lib/social/grab-url";
import { Spinner } from "./spinner";

const KEY = "vvvion.grab";
const kept = (): string => { try { return sessionStorage.getItem(KEY) ?? ""; } catch { return ""; } };
const keep = (task: string) => { try { if (task) sessionStorage.setItem(KEY, task); else sessionStorage.removeItem(KEY); } catch { /* the page still works */ } };
const ICONS: Record<GrabKind, typeof Film> = { video: Film, audio: AudioLines, photo: ImageIcon };

async function ask<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const token = getBearerToken();
  const res = await fetch(`/api/grab${path}`, {
    method: body ? "POST" : "GET", credentials: "same-origin", signal,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null) as (T & { message?: string }) | null;
  if (!res.ok || !data) throw Object.assign(new Error(data?.message || "Не скачалось"), { status: res.status });
  return data;
}

export function Grabber({ onBack }: { onBack: () => void }) {
  const tx = useTx();
  const locale = tx({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" });
  const [url, setUrl] = useState("");
  const [looking, setLooking] = useState(false);
  const [look, setLook] = useState<GrabLook | null>(null);
  const [task, setTask] = useState<GrabTask | null>(null);
  const [error, setError] = useState("");
  const [bare, setBare] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const active = task !== null && (task.state === "wait" || task.state === "load" || task.state === "join");
  const size = (bytes: number) => bytes < 1_048_576 ? `${Math.max(1, Math.round(bytes / 1024))} ${tx({ ru: "КБ", en: "KB", kk: "КБ" })}`
    : bytes < 1_073_741_824 ? `${(bytes / 1_048_576).toLocaleString(locale, { maximumFractionDigits: bytes < 104_857_600 ? 1 : 0 })} ${tx({ ru: "МБ", en: "MB", kk: "МБ" })}`
      : `${(bytes / 1_073_741_824).toLocaleString(locale, { maximumFractionDigits: 2 })} ${tx({ ru: "ГБ", en: "GB", kk: "ГБ" })}`;
  const long = (seconds: number) => `${seconds >= 3600 ? `${Math.floor(seconds / 3600)}:` : ""}${String(Math.floor(seconds / 60) % 60).padStart(seconds >= 3600 ? 2 : 1, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  useEffect(() => {
    // The download goes on without the page: after a return it is shown again.
    const old = kept();
    if (old) void ask<GrabTask>(`?task=${encodeURIComponent(old)}`).then((now) => setTask((mine) => mine ?? now)).catch(() => keep(""));
    return () => abort.current?.abort();
  }, []);
  const id = task?.task ?? "";
  useEffect(() => {
    if (!active) return;
    let off = false, fails = 0, timer = 0;
    const next = () => { timer = window.setTimeout(() => void ask<GrabTask>(`?task=${encodeURIComponent(id)}`).then((now) => {
      if (off) return;
      fails = 0;
      setTask(now);
      if (now.state === "error") { setError(now.error); keep(""); }
      else if (now.state !== "done") next();
    }).catch((reason: Error & { status?: number }) => {
      if (off) return;
      fails += 1;
      if (reason.status === 410 || fails > 15) { setTask(null); keep(""); setError(reason.message); } else next();
    }), 900 + fails * 600); };
    next();
    return () => { off = true; clearTimeout(timer); };
  }, [active, id]);

  async function open(text: string) {
    if (looking) return;
    let link: string;
    try { link = normalizeGrabUrl(text); } catch (reason) { setUrl(text.trim().slice(0, 4000)); setError(reason instanceof Error ? reason.message : "Нужна ссылка"); return; }
    const controller = new AbortController();
    abort.current?.abort();
    abort.current = controller;
    setUrl(link); setError(""); setLook(null); setBare(false); setLooking(true);
    if (!active) { setTask(null); keep(""); }
    try { setLook(await ask<GrabLook>("", { action: "look", url: link }, controller.signal)); } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Не скачалось");
    } finally { if (abort.current === controller) { abort.current = null; setLooking(false); } }
  }
  async function take(option: GrabOption) {
    if (!look || active) return;
    setError("");
    try { const next = await ask<GrabTask>("", { action: "take", look: look.look, option: option.id }); keep(next.task); setTask(next); } catch (reason) { setError(reason instanceof Error ? reason.message : "Не скачалось"); }
  }
  const stop = () => { if (task) void ask("", { action: "stop", task: task.task }).catch(() => undefined); keep(""); setTask(null); };
  const clear = () => { abort.current?.abort(); abort.current = null; setLooking(false); setLook(null); setError(""); setUrl(""); if (!active) { setTask(null); keep(""); } };
  const paste = () => void navigator.clipboard.readText().then((text) => open(text)).catch(() => toast(tx({ ru: "Вставьте ссылку в поле вручную", en: "Paste the link into the field", kk: "Сілтемені өріске қойыңыз" })));
  const share = (file: GrabTask["files"][number]) => void (async () => {
    try {
      const blob = file.bytes < 60_000_000 ? await fetch(file.url).then((res) => res.ok ? res.blob() : null) : null, one = blob && new File([blob], file.name, { type: file.mime });
      if (one && navigator.canShare?.({ files: [one] })) await navigator.share({ files: [one] });
      else toast(tx({ ru: "Сохраните файл и отправьте его из галереи", en: "Save the file and share it from the gallery", kk: "Файлды сақтап, галереядан жіберіңіз" }));
    } catch { /* the person closed the sheet */ }
  })();
  const groups = (["video", "audio", "photo"] as const).map((kind) => ({ kind, rows: look?.options.filter((one) => one.kind === kind) ?? [] })).filter((one) => one.rows.length);
  const kinds = { video: tx({ ru: "Видео", en: "Video", kk: "Видео" }), audio: tx({ ru: "Только звук", en: "Sound only", kk: "Тек дыбыс" }), photo: tx({ ru: "Фото", en: "Photos", kk: "Фото" }) };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <button type="button" className="press inline-flex h-11 items-center gap-1 rounded-xl px-2 text-sm text-muted" onClick={onBack}>
          <ChevronLeft className="size-4" />{tx({ ru: "Сервисы", en: "Services", kk: "Сервистер" })}
        </button>
        <h3 className="font-serif text-xl">{tx({ ru: "Загрузчик", en: "Downloader", kk: "Жүктеуіш" })}</h3>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <div className="mx-auto max-w-2xl">
          <form className="mt-3 flex items-center gap-1 rounded-full border border-line bg-elev py-1.5 pl-4 pr-1.5" onSubmit={(event: FormEvent) => { event.preventDefault(); if (url.trim()) void open(url); else paste(); }}>
            <Link className="size-4 shrink-0 text-faint" aria-hidden="true" />
            <input
              value={url} maxLength={4000} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className="h-11 min-w-0 flex-1 bg-transparent px-1 text-base outline-none"
              aria-label={tx({ ru: "Ссылка", en: "Link", kk: "Сілтеме" })} placeholder={tx({ ru: "Ссылка на пост или видео", en: "Link to a post or a video", kk: "Пост не бейне сілтемесі" })}
              onChange={(event) => { setUrl(event.target.value); if (error) setError(""); }}
              onPaste={(event) => { const text = event.clipboardData.getData("text/plain"); if (text.trim()) { event.preventDefault(); void open(text); } }}
            />
            {url ? <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-full text-muted" aria-label={tx({ ru: "Очистить", en: "Clear", kk: "Тазалау" })} onClick={clear}><X className="size-4" /></button> : null}
            <button type="submit" disabled={looking} className="press inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-accent px-4 text-sm font-medium text-accent-fg">
              {looking ? <Spinner className="size-4" /> : url ? tx({ ru: "Найти", en: "Find", kk: "Табу" }) : <><ClipboardPaste className="size-4" />{tx({ ru: "Вставить", en: "Paste", kk: "Қою" })}</>}
            </button>
          </form>

          {error ? (
            <div className="mt-4 rounded-3xl border border-danger/30 bg-danger/5 p-4" role="alert">
              <p className="text-sm text-danger"><FriendlyErrorText error={error} /></p>
              {url ? <button type="button" className="press mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm" onClick={() => void open(url)}><RotateCw className="size-4" />{tx({ ru: "Попробовать ещё раз", en: "Try again", kk: "Қайталау" })}</button> : null}
            </div>
          ) : null}

          {looking ? (
            <div className="mt-4 flex gap-4 rounded-[1.75rem] border border-line bg-elev p-4" role="status">
              <span className="animate-pulse bg-subtle h-24 w-32 shrink-0 rounded-2xl" />
              <span className="flex min-w-0 flex-1 flex-col gap-2 pt-2"><span className="animate-pulse bg-subtle h-4 w-4/5 rounded" /><span className="animate-pulse bg-subtle h-3 w-1/2 rounded" />
                <span className="mt-1 text-xs text-muted">{tx({ ru: "Открываю запись. Это занимает до полуминуты.", en: "Opening the post. It takes up to half a minute.", kk: "Жазбаны ашып жатырмын. Жарты минутқа дейін." })}</span></span>
            </div>
          ) : null}

          {look ? (
            <section className="mt-4 overflow-hidden rounded-[1.75rem] border border-line bg-elev">
              {look.cover && !bare ? <img src={look.cover} alt="" className="max-h-72 w-full bg-black object-contain" onError={() => setBare(true)} /> : null}
              <div className="p-4">
                <p className="line-clamp-3 text-base font-medium leading-snug">{look.title}</p>
                <p className="mt-1 text-sm text-muted">{[look.siteName, look.author, look.seconds ? long(look.seconds) : "", look.count > 1 ? `${look.count} ${tx({ ru: "файлов", en: "files", kk: "файл" })}` : ""].filter(Boolean).join(", ")}</p>
                {groups.map(({ kind, rows }) => {
                  const Icon = ICONS[kind];
                  return (
                    <div key={kind} className="mt-4">
                      <p className="flex items-center gap-2 text-sm font-medium"><Icon className="size-4 text-muted" />{kinds[kind]}</p>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {rows.map((one) => (
                          <button key={one.id} type="button" disabled={active} className="press min-h-14 rounded-2xl border border-line bg-bg px-3 py-2 text-left disabled:opacity-40" onClick={() => void take(one)}>
                            <span className="block text-sm font-medium">{one.label}{kind === "video" && one.hint ? <span className="ml-1.5 text-xs font-normal text-muted">{one.hint}</span> : null}</span>
                            <span className="block text-xs text-muted">{one.bytes ? `≈ ${size(one.bytes)}` : kind === "video" ? tx({ ru: "размер узнаем", en: "size unknown", kk: "көлемі белгісіз" }) : one.hint}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {active && task ? (
            <section className="mt-4 rounded-[1.75rem] border border-line bg-elev p-4" role="status">
              <div className="flex items-baseline justify-between gap-3">
                <p className="truncate text-sm font-medium">{task.state === "wait" ? tx({ ru: "Жду очереди", en: "Waiting in line", kk: "Кезекте" }) : task.state === "join" ? tx({ ru: "Собираю файл", en: "Putting the file together", kk: "Файлды құрап жатырмын" }) : tx({ ru: "Скачиваю", en: "Downloading", kk: "Жүктеп жатырмын" })}</p>
                <p className="font-serif text-2xl tabular-nums">{task.pct}%</p>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-subtle"><div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(2, task.pct)}%` }} /></div>
              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted">
                <span className="tabular-nums">{task.loaded ? `${size(task.loaded)}${task.total > task.loaded ? ` ${tx({ ru: "из", en: "of", kk: "/" })} ${size(task.total)}` : ""}` : ""}{task.speed ? `, ${size(task.speed)}/${tx({ ru: "с", en: "s", kk: "с" })}` : ""}</span>
                <button type="button" className="press inline-flex min-h-11 items-center gap-1.5 px-2 text-sm" onClick={stop}><X className="size-4" />{tx({ ru: "Остановить", en: "Stop", kk: "Тоқтату" })}</button>
              </div>
            </section>
          ) : null}

          {task?.state === "done" ? task.files.map((file) => (
            <section key={file.url} className="mt-4 rounded-[1.75rem] border border-line bg-elev p-4">
              {file.kind === "photo" ? <img src={`${file.url}&view=1`} alt="" className="max-h-[28rem] w-full rounded-2xl bg-black object-contain" /> : null}
              {file.kind === "video" ? <FileVideo src={`${file.url}&view=1`} name={file.name} /> : null}
              {file.kind === "audio" ? <audio src={`${file.url}&view=1`} controls className="w-full" /> : null}
              <p className="mt-3 line-clamp-2 text-sm font-medium">{file.name}</p>
              <p className="mt-0.5 text-xs text-muted">{size(file.bytes)}</p>
              <div className="mt-3 flex gap-2">
                <a href={file.url} download={file.name} className="press inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent px-3 text-sm font-medium text-accent-fg"><Download className="size-4" />{tx({ ru: "Сохранить на устройство", en: "Save to the device", kk: "Құрылғыға сақтау" })}</a>
                <button type="button" className="press grid size-12 shrink-0 place-items-center rounded-2xl border border-line" aria-label={tx({ ru: "Поделиться", en: "Share", kk: "Бөлісу" })} onClick={() => share(file)}><Share2 className="size-4" /></button>
              </div>
            </section>
          )) : null}
          {task?.state === "done" ? <p className="mt-3 px-1 text-xs text-muted">{tx({ ru: "Файл ждёт на сервере 20 минут, потом удаляется.", en: "The file waits on the server for 20 minutes and is then deleted.", kk: "Файл серверде 20 минут күтеді, кейін жойылады." })}</p> : null}

          {!look && !looking && !task ? (
            <section className="mt-6 px-1">
              <p className="text-sm font-medium">{tx({ ru: "Откуда можно скачать", en: "Where from", kk: "Қайдан жүктеуге болады" })}</p>
              <div className="mt-3 flex flex-wrap gap-2">{Object.entries(CLIP_NAMES).map(([key, name]) => <span key={key} className="rounded-full bg-subtle px-3 py-1.5 text-xs text-muted">{name}</span>)}</div>
              <p className="mt-4 text-sm leading-relaxed text-muted">{tx({
                ru: "Видео, звук, фото и альбомы из открытых записей, файл до 700 МБ. Закрытые записи и то, что сеть показывает только после входа, не скачаются. Берите то, на что у вас есть право.",
                en: "Videos, sound, photos and albums from public posts, up to 700 MB a file. Private posts and those a network shows only after sign-in will not download. Take what you have the right to.",
                kk: "Ашық жазбалардан бейне, дыбыс, фото және альбомдар, файл 700 МБ-қа дейін. Жабық жазбалар жүктелмейді. Құқығыңыз бар материалды ғана алыңыз.",
              })}</p>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
