import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUp, Download, ImagePlus, Loader2, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useLang, useTx } from "@/lib/lang";
import { loadStudio, removeVideo, startVideo, type StudioState } from "@/lib/social/studio";
import { videoOptions, VIDEO_ACTIVE_LIMIT, VIDEO_PROMPT_MAX, type VideoAspect, type VideoJob, type VideoResolution } from "@/lib/social/studio-core";
import { PageLoader } from "./page-loader";
import { WorkspaceDock } from "./workspace-dock";
import "./artifacts.css";
import "./studio.css";

const DRAFT = "vvvion.studio.draft";

/** Large phone photos are reduced before upload; the clip is at most 720p anyway. */
async function readFrame(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.88);
}

function Pick<T extends string | number>({ label, value, options, onChange, disabled, name }: {
  label: string; value: T; options: readonly T[]; onChange: (value: T) => void; disabled?: boolean; name?: (value: T) => string;
}) {
  return (
    <select className="st-pick" aria-label={label} title={label} value={String(value)} disabled={disabled || options.length < 2}
      onChange={(event) => { const next = options.find((item) => String(item) === event.target.value); if (next !== undefined) onChange(next); }}>
      {options.map((item) => <option key={String(item)} value={String(item)}>{name ? name(item) : String(item)}</option>)}
    </select>
  );
}

export function StudioPage() {
  const tx = useTx();
  const lang = useLang();
  const { user, isPending } = useCurrentUserState();
  const userId = user && !user.isDevFallback ? user.id : null;
  const [state, setState] = useState<StudioState | null>(null);
  const [failed, setFailed] = useState("");
  const [prompt, setPrompt] = useState("");
  const [modelName, setModelName] = useState("");
  const [seconds, setSeconds] = useState(8);
  const [aspect, setAspect] = useState<VideoAspect>("16:9");
  const [resolution, setResolution] = useState<VideoResolution>("720p");
  const [image, setImage] = useState("");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await loadStudio();
      if (mine !== turn.current) return;
      setState(next);
      setFailed("");
    } catch (error) {
      if (mine === turn.current) setFailed(error instanceof Error ? error.message : "error");
    }
  }, []);
  useEffect(() => {
    if (isPending || !userId) return;
    void load();
    return () => { turn.current += 1; };
  }, [isPending, userId, load]);
  useEffect(() => { try { setPrompt(sessionStorage.getItem(DRAFT) ?? ""); } catch { /* optional */ } }, []);
  useEffect(() => { try { sessionStorage.setItem(DRAFT, prompt); } catch { /* optional */ } }, [prompt]);

  const active = state?.jobs.filter((job) => job.status === "queued" || job.status === "running").length ?? 0;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 6_000);
    return () => window.clearInterval(timer);
  }, [active, load]);

  const usable = state?.models.filter((item) => !item.premiumOnly || state.premium || state.admin) ?? [];
  const model = state?.models.find((item) => item.name === modelName) ?? usable[0] ?? state?.models[0];
  const locked = Boolean(model?.premiumOnly && !state?.premium && !state?.admin);
  const options = videoOptions(model?.protocol ?? "xai");
  // A choice the selected model does not support falls back to its nearest value.
  const length = options.seconds.includes(seconds) ? seconds : options.seconds.find((item) => item >= seconds) ?? options.seconds[options.seconds.length - 1];
  const shape = options.aspects.includes(aspect) ? aspect : options.aspects[0];
  const quality = options.resolutions.includes(resolution) ? resolution : options.resolutions[options.resolutions.length - 1];

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!model || locked || sending || prompt.trim().length < 3 || active >= VIDEO_ACTIVE_LIMIT) return;
    setSending(true);
    try {
      await startVideo({ data: { model: model.name, prompt: prompt.trim(), seconds: length, aspect: shape, resolution: quality, image } });
      setPrompt("");
      setImage("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tx({ ru: "Не удалось начать", en: "Couldn’t start", kk: "Басталмады" }));
    } finally {
      setSending(false);
      void load();
    }
  }
  async function attach(file: File | undefined) {
    if (!file) return;
    try { setImage(await readFrame(file)); }
    catch { toast.error(tx({ ru: "Эту картинку не удалось прочитать", en: "Couldn’t read this image", kk: "Бұл сурет оқылмады" })); }
  }
  async function remove(job: VideoJob) {
    if (job.status === "done" && !window.confirm(tx({ ru: "Удалить это видео?", en: "Delete this video?", kk: "Бұл видео жойылсын ба?" }))) return;
    try {
      await removeVideo({ data: job.id });
      await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Error"); }
  }

  let body;
  if (isPending || (userId && !state && !failed)) body = <PageLoader />;
  else if (!userId) body = (
    <div className="wp-empty">
      <strong>{tx({ ru: "Видео по описанию", en: "Video from a description", kk: "Сипаттама бойынша видео" })}</strong>
      <p>{tx({ ru: "Войдите, чтобы создавать ролики и хранить их в аккаунте.", en: "Sign in to create clips and keep them in your account.", kk: "Роликтер жасап, аккаунтта сақтау үшін кіріңіз." })}</p>
      <Link className="press wp-button wp-primary" to="/login" search={{ lang, redirect: "/studio" }}>{tx({ ru: "Войти", en: "Sign in", kk: "Кіру" })}</Link>
    </div>
  );
  else if (!state) body = (
    <div className="wp-empty" role="alert"><p>{failed}</p><button type="button" className="press wp-button" onClick={() => void load()}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button></div>
  );
  else body = (
    <>
      {!state.models.length ? (
        <div className="wp-empty">
          <strong>{tx({ ru: "Модель видео ещё не подключена", en: "No video model is connected yet", kk: "Видео моделі әлі қосылмаған" })}</strong>
          {state.admin ? <>
            <p>{tx({ ru: "Добавьте модель и ключ API: Администрирование → Служебное → Видео для Studio.", en: "Add a model and API key: Admin → Service → Studio video.", kk: "Модель мен API кілтін қосыңыз: Әкімшілік → Қызметтік → Studio видеосы." })}</p>
            <Link className="press wp-button wp-primary" to="/" search={{ lang, place: "admin", adminTab: "service" }}>{tx({ ru: "Открыть настройки", en: "Open settings", kk: "Баптауларды ашу" })}</Link>
          </> : <p>{tx({ ru: "Создание видео появится, когда администратор её включит.", en: "Video creation starts once an administrator enables it.", kk: "Әкімші қосқаннан кейін видео жасауға болады." })}</p>}
        </div>
      ) : !state.jobs.length ? (
        <div className="wp-empty">
          <strong>{tx({ ru: "Опишите первый ролик", en: "Describe your first clip", kk: "Алғашқы роликті сипаттаңыз" })}</strong>
          <p>{tx({ ru: "Скажите, кто или что в кадре, что происходит и как движется камера. Можно добавить картинку: она станет первым кадром.", en: "Say who or what is in frame, what happens and how the camera moves. You can add a picture as the first frame.", kk: "Кадрда кім не не бар, не болып жатыр және камера қалай қозғалатынын жазыңыз. Бірінші кадр ретінде сурет қосуға болады." })}</p>
        </div>
      ) : null}
      <div className="st-grid">
        {state.jobs.map((job) => (
          <article key={job.id} className="st-job">
            <div className="st-frame" data-aspect={job.aspect}>
              {job.status === "done" ? <video controls playsInline preload="metadata" src={`/api/studio/${job.id}`} />
                : job.status === "failed" ? <p role="status">{job.error || tx({ ru: "Видео не получилось", en: "The video failed", kk: "Видео жасалмады" })}</p>
                : <p role="status"><Loader2 aria-hidden className="animate-spin" />{tx({ ru: "Создаётся, обычно это несколько минут", en: "Creating, usually a few minutes", kk: "Жасалуда, әдетте бірнеше минут" })}</p>}
            </div>
            <p className="st-prompt" title={job.prompt}>{job.prompt}</p>
            <footer>
              <span>{job.seconds} {tx({ ru: "с", en: "s", kk: "с" })} · {job.aspect} · {job.resolution}</span>
              <div>
                <button type="button" className="press ap-icon" onClick={() => { setPrompt(job.prompt); field.current?.focus(); }} aria-label={tx({ ru: "Взять описание", en: "Reuse description", kk: "Сипаттаманы алу" })}><RotateCcw aria-hidden /></button>
                {job.status === "done" ? <a className="press ap-icon" href={`/api/studio/${job.id}?download`} download aria-label={tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })}><Download aria-hidden /></a> : null}
                {job.status === "done" || job.status === "failed" ? <button type="button" className="press ap-icon" onClick={() => void remove(job)} aria-label={tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}><Trash2 aria-hidden /></button> : null}
              </div>
            </footer>
          </article>
        ))}
      </div>
    </>
  );
  return (
    <div className="wp">
      <main className="wp-main"><header><h1>Studio</h1></header>{body}</main>
      <div className="wd-page st-dock">
        {state && model ? (
          <form className="st-form" onSubmit={(event) => void send(event)}>
            {image ? <div className="st-image"><img src={image} alt={tx({ ru: "Первый кадр", en: "First frame", kk: "Бірінші кадр" })} /><button type="button" className="press ap-icon" onClick={() => setImage("")} aria-label={tx({ ru: "Убрать кадр", en: "Remove frame", kk: "Кадрды алып тастау" })}><X aria-hidden /></button></div> : null}
            <textarea ref={field} rows={2} value={prompt} maxLength={VIDEO_PROMPT_MAX} onChange={(event) => setPrompt(event.target.value)}
              aria-label={tx({ ru: "Описание видео", en: "Video description", kk: "Видео сипаттамасы" })} placeholder={tx({ ru: "Опишите видео", en: "Describe a video", kk: "Видеоны сипаттаңыз" })}
              onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void send(); }} />
            {locked ? <p className="st-note">{tx({ ru: "Эта модель входит в VVVion Premium.", en: "This model is included in VVVion Premium.", kk: "Бұл модель VVVion Premium құрамында." })} <Link to="/" search={{ lang, place: "shop", s: "subs" }}>{tx({ ru: "Смотреть Premium", en: "See Premium", kk: "Premium көру" })}</Link></p>
              : active >= VIDEO_ACTIVE_LIMIT ? <p className="st-note">{tx({ ru: "Следующее видео можно начать, когда будет готово одно из текущих.", en: "You can start another once one of the current videos is ready.", kk: "Ағымдағы видеолардың бірі дайын болғанда келесісін бастай аласыз." })}</p> : null}
            <div className="st-row">
              <button type="button" className="press ap-icon" onClick={() => picker.current?.click()} aria-label={tx({ ru: "Добавить первый кадр", en: "Add a first frame", kk: "Бірінші кадр қосу" })}><ImagePlus aria-hidden /></button>
              <input ref={picker} type="file" accept="image/*" hidden onChange={(event) => { void attach(event.target.files?.[0]); event.target.value = ""; }} />
              <div className="st-picks">
                <Pick label={tx({ ru: "Модель", en: "Model", kk: "Модель" })} value={model.name} options={state.models.map((item) => item.name)} onChange={setModelName} name={(value) => state.models.find((item) => item.name === value)?.displayName ?? value} />
                <Pick label={tx({ ru: "Длина", en: "Length", kk: "Ұзақтығы" })} value={length} options={options.seconds} onChange={setSeconds} name={(value) => `${value} ${tx({ ru: "с", en: "s", kk: "с" })}`} />
                <Pick label={tx({ ru: "Формат кадра", en: "Aspect ratio", kk: "Кадр пішімі" })} value={shape} options={options.aspects} onChange={setAspect} disabled={Boolean(image) && model.protocol === "xai"} />
                <Pick label={tx({ ru: "Качество", en: "Quality", kk: "Сапа" })} value={quality} options={options.resolutions} onChange={setResolution} />
              </div>
              <button type="submit" className="press st-send" disabled={sending || locked || prompt.trim().length < 3 || active >= VIDEO_ACTIVE_LIMIT}
                aria-label={tx({ ru: "Создать видео", en: "Create video", kk: "Видео жасау" })}>{sending ? <Loader2 aria-hidden className="animate-spin" /> : <ArrowUp aria-hidden />}</button>
            </div>
          </form>
        ) : null}
        <WorkspaceDock active="studio" />
      </div>
    </div>
  );
}
