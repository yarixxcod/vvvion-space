import { Spinner } from "./spinner";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUp, Check, Clapperboard, Download, ImagePlus, Images, ListVideo, MoreHorizontal, Plus, RotateCcw, Scissors, Search, SlidersHorizontal, Star, StepForward, Trash2, Volume2, VolumeX, WandSparkles, X } from "lucide-react";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { txNow, useLang, useTx } from "@/lib/lang";
import { improveVideoPrompt, joinVideoJobs, loadStudio, removeVideo, splitVideoIdea, startBoard, startVideo, starVideoJob, takeLastFrame, type StudioState } from "@/lib/social/studio";
import { BOARD_MAX, videoCaps, VIDEO_ACTIVE_LIMIT, VIDEO_PROMPT_MAX, type VideoAspect, type VideoCaps, type VideoJob, type VideoMode, type VideoResolution } from "@/lib/social/studio-core";
import { PRESET_GROUPS, PRESETS, presetOf, TEMPLATES, type Template } from "@/lib/social/studio-presets";
import { handDraft } from "./artifact-context";
import { HoldSheet } from "./hold-sheet";
import { PageLoader } from "./page-loader";
import { WorkBack, WorkMenu } from "./main-menu";
import "./artifacts.css";
import "./studio.css";

const DRAFT = "vvvion.studio.draft";
const SCENES = "vvvion.studio.scenes";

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

function Elapsed({ since }: { since: string }) {
  const tx = useTx();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1_000); return () => window.clearInterval(timer); }, []);
  const passed = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1_000));
  if (!Number.isFinite(passed)) return null;
  return <time className="st-time" aria-label={tx({ ru: "Прошло", en: "Elapsed", kk: "Өтті" })}>{Math.floor(passed / 60)}:{String(passed % 60).padStart(2, "0")}</time>;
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

const FALLBACK: VideoCaps = videoCaps({ name: "", protocol: "xai" });
type Pictures = { image: string; last: string; refs: string[] };
const NONE: Pictures = { image: "", last: "", refs: [] };

export function StudioPage() {
  const tx = useTx();
  const lang = useLang();
  const navigate = useNavigate();
  const { user, isPending } = useCurrentUserState();
  const userId = user && !user.isDevFallback ? user.id : null;
  const [state, setState] = useState<StudioState | null>(null);
  const [failed, setFailed] = useState("");
  const [kind, setKind] = useState<"clip" | "board">("clip");
  const [prompt, setPrompt] = useState("");
  const [scenes, setScenes] = useState<string[]>(["", ""]);
  const [story, setStory] = useState("");
  const [menu, setMenu] = useState<VideoJob | null>(null);
  const [sure, setSure] = useState(false);
  const [linked, setLinked] = useState(true);
  const [presets, setPresets] = useState<string[]>([]);
  const [modelName, setModelName] = useState("");
  const [seconds, setSeconds] = useState(8);
  const [aspect, setAspect] = useState<VideoAspect>("16:9");
  const [resolution, setResolution] = useState<VideoResolution>("720p");
  const [audio, setAudio] = useState(true);
  const [negative, setNegative] = useState("");
  const [seed, setSeed] = useState("");
  const [pictures, setPictures] = useState<Pictures>(NONE);
  /** A finished clip that is being changed or gone on with. */
  const [from, setFrom] = useState<{ mode: VideoMode; job: VideoJob } | null>(null);
  const [sending, setSending] = useState(false);
  const [improving, setImproving] = useState(false);
  const [taking, setTaking] = useState("");
  const [over, setOver] = useState(false);
  const [director, setDirector] = useState(false);
  const [shown, setShown] = useState<"all" | "star" | "board">("all");
  const [chosen, setChosen] = useState<string[] | null>(null);
  const known = useRef(new Map<string, string>());
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const slot = useRef<"image" | "last" | "refs">("image");
  const turn = useRef(0);
  const closeDirector = useCallback(() => setDirector(false), []);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await loadStudio();
      if (mine !== turn.current) return;
      // A clip can take minutes: say it is ready even if the person has scrolled away or is writing the next one.
      for (const job of next.jobs) {
        const before = known.current.get(job.id);
        if (before && before !== job.status && job.status === "done") toast.success(txNow({ ru: "Видео готово", en: "The video is ready", kk: "Видео дайын" }));
        known.current.set(job.id, job.status);
      }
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
  useEffect(() => { try { setPrompt(sessionStorage.getItem(DRAFT) ?? ""); const old: unknown = JSON.parse(sessionStorage.getItem(SCENES) ?? "[]"); if (Array.isArray(old) && old.length > 1) setScenes(old.map(String).slice(0, BOARD_MAX)); } catch { /* optional */ } }, []);
  useEffect(() => { try { if (scenes.some(Boolean)) sessionStorage.setItem(SCENES, JSON.stringify(scenes)); else sessionStorage.removeItem(SCENES); } catch { /* optional */ } }, [scenes]);
  useEffect(() => { try { sessionStorage.setItem(DRAFT, prompt); } catch { /* optional */ } }, [prompt]);

  const jobs = state?.jobs ?? [];
  const going = jobs.filter((job) => job.status === "queued" || job.status === "running").length;
  const active = jobs.filter((job) => (job.status === "queued" || job.status === "running") && !job.waits).length;
  useEffect(() => {
    if (!going) return;
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 6_000);
    return () => window.clearInterval(timer);
  }, [going, load]);

  const usable = state?.models.filter((item) => !item.premiumOnly || state.premium || state.admin) ?? [];
  const model = state?.models.find((item) => item.name === modelName) ?? usable[0] ?? state?.models[0];
  const locked = Boolean(model?.premiumOnly && !state?.premium && !state?.admin);
  const caps = model?.caps ?? FALLBACK;
  // A choice the selected model does not support falls back to its nearest value.
  const length = caps.seconds.includes(seconds) ? seconds : caps.seconds.find((item) => item >= seconds) ?? caps.seconds[caps.seconds.length - 1];
  const shape = caps.aspects.includes(aspect) ? aspect : caps.aspects[0];
  const quality = caps.resolutions.includes(resolution) ? resolution : caps.resolutions[Math.min(1, caps.resolutions.length - 1)];
  const frames: Pictures = from || kind === "board" && !caps.first ? NONE : { image: caps.first ? pictures.image : "", last: caps.last && kind === "clip" ? pictures.last : "", refs: pictures.refs.slice(0, caps.refs) };
  const list = scenes.map((text) => text.trim()).filter((text) => text.length >= 3);
  const full = active >= VIDEO_ACTIVE_LIMIT;
  const ready = Boolean(model) && !locked && !sending && !full && (kind === "board" && !from ? list.length >= 2 : prompt.trim().length >= 3);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!model || !ready) return;
    setSending(true);
    const base = {
      model: model.name, prompt: prompt.trim(), seconds: length, aspect: shape, resolution: quality, ...frames, presets, negative: negative.trim(), audio,
      seed: /^\d{1,10}$/.test(seed) ? Number(seed) : null, mode: from?.mode ?? "create", source: from?.job.id ?? "",
    };
    try {
      if (kind === "board" && !from) { await startBoard({ data: { base: { ...base, prompt: list[0] }, scenes: list, linked: linked && caps.first } }); setScenes(["", ""]); }
      else { await startVideo({ data: base }); setPrompt(""); }
      setPictures((now) => ({ ...NONE, refs: now.refs }));
      setFrom(null);
      setDirector(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tx({ ru: "Не удалось начать", en: "Couldn’t start", kk: "Басталмады" }));
    } finally {
      setSending(false);
      void load();
    }
  }
  async function attach(files: File[]) {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (!images.length) return;
    try {
      const read = await Promise.all(images.slice(0, slot.current === "refs" ? caps.refs : 1).map(readFrame));
      setFrom(null);
      setPictures((now) => slot.current === "refs" ? { ...now, refs: [...now.refs, ...read].slice(0, caps.refs) } : { ...now, [slot.current]: read[0] });
    } catch { toast.error(tx({ ru: "Эту картинку не удалось прочитать", en: "Couldn’t read this image", kk: "Бұл сурет оқылмады" })); }
  }
  const pickFor = (where: "image" | "last" | "refs") => { slot.current = where; if (picker.current) { picker.current.multiple = where === "refs"; picker.current.click(); } };
  function reuse(job: VideoJob) {
    setFrom(null); setKind("clip");
    setPrompt(job.prompt); setSeconds(job.seconds); setAspect(job.aspect); setResolution(job.resolution);
    setPresets(job.presets); setNegative(job.negative); setSeed(job.seed === null ? "" : String(job.seed)); setAudio(job.audio);
    if (state?.models.some((item) => item.name === job.model)) setModelName(job.model);
    field.current?.focus();
  }
  /** A model that can extend or edit takes the clip itself; any other one begins with its last frame. */
  function takeSource(job: VideoJob, mode: "edit" | "extend") {
    const fits = (item: StudioState["models"][number]) => mode === "edit" ? item.caps.edit : item.caps.extend;
    const own = usable.find((item) => item.name === job.model);
    const able = own && fits(own) ? own : usable.find((item) => fits(item) && item.protocol !== "openai");
    if (!able) { if (mode === "extend") void goOn(job); else toast(tx({ ru: "Ни одна из подключённых моделей не меняет готовое видео", en: "No connected model can edit a finished video", kk: "Қосылған модельдердің ешқайсысы дайын видеоны өзгертпейді" })); return; }
    setModelName(able.name); setKind("clip"); setPictures(NONE); setFrom({ mode, job }); setPrompt(""); setSeconds(mode === "extend" ? 5 : job.seconds);
    field.current?.focus();
  }
  async function goOn(job: VideoJob) {
    if (taking) return;
    setTaking(job.id);
    try {
      const { image } = await takeLastFrame({ data: job.id });
      reuse(job);
      setPrompt("");
      setPictures({ ...NONE, image });
    } catch (error) { toast.error(error instanceof Error ? error.message : tx({ ru: "Последний кадр не удалось взять", en: "Couldn’t take the last frame", kk: "Соңғы кадр алынбады" })); }
    finally { setTaking(""); }
  }
  async function improve() {
    if (improving || prompt.trim().length < 3) return;
    setImproving(true);
    try { setPrompt((await improveVideoPrompt({ data: prompt })).text); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Error"); }
    finally { setImproving(false); }
  }
  async function split() {
    if (improving || story.trim().length < 10) return;
    setImproving(true);
    try { const made = (await splitVideoIdea({ data: story })).scenes; setScenes(made); setStory(""); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Error"); }
    finally { setImproving(false); }
  }
  async function remove(job: VideoJob) {
    try { await removeVideo({ data: job.id }); await load(); } catch (error) { toast.error(error instanceof Error ? error.message : "Error"); }
  }
  async function star(job: VideoJob) {
    setState((now) => now && { ...now, jobs: now.jobs.map((item) => item.id === job.id ? { ...item, starred: !item.starred } : item) });
    try { await starVideoJob({ data: { id: job.id, on: !job.starred } }); } catch { void load(); }
  }
  async function join() {
    if (!chosen || chosen.length < 2 || sending) return;
    setSending(true);
    try { await joinVideoJobs({ data: chosen }); setChosen(null); toast.success(tx({ ru: "Видео склеены", en: "The clips are joined", kk: "Видеолар біріктірілді" })); await load(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Error"); }
    finally { setSending(false); }
  }
  function apply(template: Template) {
    setKind("clip"); setFrom(null); setPrompt(template.prompt[lang]); setPresets(template.presets); setAspect(template.aspect); setSeconds(template.seconds);
    field.current?.focus();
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
  else if (!state.models.length && !state.jobs.length) body = (
    <div className="wp-empty">
      <strong>{tx({ ru: "Модель видео ещё не подключена", en: "No video model is connected yet", kk: "Видео моделі әлі қосылмаған" })}</strong>
      {state.admin ? <>
        <p>{tx({ ru: "Добавьте модель и ключ API: Администрирование → ИИ → Видео и голос.", en: "Add a model and API key: Admin → AI → Video and voice.", kk: "Модель мен API кілтін қосыңыз: Әкімшілік → ЖИ → Видео мен дауыс." })}</p>
        <Link className="press wp-button wp-primary" to="/" search={{ lang, place: "admin", adminTab: "studio" }}>{tx({ ru: "Открыть настройки", en: "Open settings", kk: "Баптауларды ашу" })}</Link>
      </> : <>
        <p>{tx({ ru: "Как только видео включат, здесь можно будет снимать ролики. А картинку ИИ нарисует уже сейчас, потом она станет первым кадром.", en: "Clips will be made here as soon as video is switched on. The AI can draw a picture right now, and later it becomes the first frame.", kk: "Видео қосылғанда роликтер осында түсіріледі. Ал суретті ЖИ қазір-ақ салады, кейін ол бірінші кадр болады." })}</p>
        <button type="button" className="press wp-button wp-primary" onClick={() => { handDraft(tx({ ru: "Нарисуй картинку: ", en: "Draw a picture: ", kk: "Сурет сал: " })); void navigate({ to: "/", search: { ...(lang === "ru" ? {} : { lang }), new: true } }); }}>{tx({ ru: "Нарисовать картинку", en: "Draw a picture", kk: "Сурет салу" })}</button>
      </>}
    </div>
  );
  else {
    const rows = jobs.filter((job) => shown === "all" || (shown === "star" ? job.starred : Boolean(job.board)));
    body = (
      <>
        {state.jobs.length ? (
          <div className="st-filter">
            <div role="group" aria-label={tx({ ru: "Какие видео показать", en: "Which videos to show", kk: "Қай видеоларды көрсету" })}>
              {([["all", tx({ ru: "Все", en: "All", kk: "Барлығы" })], ["star", tx({ ru: "Избранные", en: "Favourites", kk: "Таңдаулылар" })], ["board", tx({ ru: "Раскадровки", en: "Storyboards", kk: "Сториборд" })]] as const).map(([id, name]) => <button key={id} type="button" className="press" aria-pressed={shown === id} onClick={() => setShown(id)}>{name}</button>)}
            </div>
            {chosen ? <span className="st-joining"><button type="button" className="press wp-button wp-primary" disabled={chosen.length < 2 || sending} onClick={() => void join()}>{sending ? <Spinner /> : null}{tx({ ru: "Склеить", en: "Join", kk: "Біріктіру" })} {chosen.length || ""}</button><button type="button" className="press ap-icon" onClick={() => setChosen(null)} aria-label={tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}><X aria-hidden /></button></span>
              : state.jobs.filter((job) => job.status === "done").length > 1 ? <button type="button" className="press wp-button" onClick={() => setChosen([])}><Scissors aria-hidden className="size-4" />{tx({ ru: "Склеить", en: "Join", kk: "Біріктіру" })}</button> : null}
          </div>
        ) : (
          <section className="st-start">
            <h2>{tx({ ru: "С чего начать", en: "Where to start", kk: "Неден бастау керек" })}</h2>
            <p>{tx({ ru: "Возьмите готовую сцену и поменяйте слова под себя.", en: "Take a ready scene and change the words.", kk: "Дайын көріністі алып, сөздерін өзгертіңіз." })}</p>
            <ul>{TEMPLATES.map((item) => <li key={item.id}><button type="button" className="press" onClick={() => apply(item)}><b>{item.name[lang]}</b><span>{item.prompt[lang]}</span><small>{item.presets.map((id) => presetOf(id)?.name[lang]).filter(Boolean).join(", ")}</small></button></li>)}</ul>
          </section>
        )}
        {state.jobs.length && !rows.length ? <p className="st-none">{tx({ ru: "Здесь пока пусто.", en: "Nothing here yet.", kk: "Мұнда әзірге бос." })}</p> : null}
        <div className="st-grid">
          {rows.map((job) => {
            const at = chosen?.indexOf(job.id) ?? -1;
            const say = { star: job.starred ? tx({ ru: "Убрать из избранных", en: "Remove from favourites", kk: "Таңдаулылардан алу" }) : tx({ ru: "В избранные", en: "Add to favourites", kk: "Таңдаулыларға қосу" }), more: `${tx({ ru: "Действия", en: "Actions", kk: "Әрекеттер" })}: ${job.prompt.slice(0, 60)}` };
            const names = [job.mode === "edit" ? tx({ ru: "правка", en: "edit", kk: "түзету" }) : job.mode === "extend" ? tx({ ru: "продолжение", en: "extension", kk: "жалғасы" }) : "", ...job.presets.map((id) => presetOf(id)?.name[lang] ?? "")].filter(Boolean);
            return (
              <article key={job.id} className="st-job">
                <div className="st-frame" data-aspect={job.aspect}>
                  {job.status === "done" ? <video controls={!chosen} playsInline preload="none" poster={`/api/studio/${job.id}?cover=1`} src={`/api/studio/${job.id}`} />
                    : job.status === "failed" ? <p role="status">{job.error || tx({ ru: "Видео не получилось", en: "The video failed", kk: "Видео жасалмады" })}</p>
                    : job.waits ? <p role="status"><ListVideo aria-hidden />{tx({ ru: "Ждёт предыдущую сцену", en: "Waits for the previous scene", kk: "Алдыңғы көріністі күтуде" })}</p>
                    : <p role="status"><Spinner />{tx({ ru: "Создаётся, обычно это несколько минут", en: "Creating, usually a few minutes", kk: "Жасалуда, әдетте бірнеше минут" })}<Elapsed since={job.createdAt} /></p>}
                  {chosen && job.status === "done" ? <button type="button" className="st-tick" aria-pressed={at >= 0} aria-label={tx({ ru: "Выбрать для склейки", en: "Choose for joining", kk: "Біріктіруге таңдау" })} onClick={() => setChosen((now) => !now ? now : now.includes(job.id) ? now.filter((id) => id !== job.id) : now.length < BOARD_MAX ? [...now, job.id] : now)}><i>{at >= 0 ? at + 1 : ""}</i></button> : null}
                </div>
                <p className="st-prompt" title={job.prompt}>{job.prompt}</p>
                {names.length ? <p className="st-names">{names.join(", ")}</p> : null}
                <footer>
                  <span>{job.seconds} {tx({ ru: "с", en: "s", kk: "с" })}, {job.aspect}, {job.resolution}</span>
                  <div>
                    {job.status === "done" ? <button type="button" className="press ap-icon" aria-pressed={job.starred} onClick={() => void star(job)} title={say.star} aria-label={say.star}><Star aria-hidden fill={job.starred ? "currentColor" : "none"} /></button> : null}
                    <button type="button" className="press ap-icon" disabled={taking === job.id} onClick={() => { setSure(false); setMenu(job); }} title={say.more} aria-label={say.more}>{taking === job.id ? <Spinner /> : <MoreHorizontal aria-hidden />}</button>
                  </div>
                </footer>
              </article>
            );
          })}
        </div>
      </>
    );
  }

  const label = { image: tx({ ru: "Первый кадр", en: "First frame", kk: "Бірінші кадр" }), last: tx({ ru: "Последний кадр", en: "Last frame", kk: "Соңғы кадр" }), refs: tx({ ru: "Образцы", en: "References", kk: "Үлгілер" }) };
  const option = (Icon: typeof Star, name: string, act: () => void) => <button type="button" className="press pj-option" onClick={() => { setMenu(null); act(); }}><Icon aria-hidden />{name}</button>;
  const thumb = (src: string, name: string, drop: () => void, key?: string) => <span key={key} className="st-image"><img src={src} alt={name} /><button type="button" className="press ap-icon" onClick={drop} aria-label={`${tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}: ${name}`}><X aria-hidden /></button><small>{name}</small></span>;
  return (
    <div className="wp st-page">
      {menu ? <HoldSheet title={menu.prompt || tx({ ru: "Склейка", en: "Joined clips", kk: "Біріктірілген" })} onClose={() => setMenu(null)}>
        <div className="pj-menu">
          {menu.status === "done" ? <>
            {option(StepForward, tx({ ru: "Продолжить это видео", en: "Go on with this video", kk: "Видеоны жалғастыру" }), () => { if (!taking) void takeSource(menu, "extend"); })}
            {usable.some((item) => item.caps.edit) ? option(WandSparkles, tx({ ru: "Изменить видео словами", en: "Change the video with words", kk: "Видеоны сөзбен өзгерту" }), () => void takeSource(menu, "edit")) : null}
          </> : null}
          {option(RotateCcw, tx({ ru: "Повторить с правками", en: "Edit and repeat", kk: "Түзетіп қайталау" }), () => reuse(menu))}
          {menu.status === "done" ? <a className="press pj-option" href={`/api/studio/${menu.id}?download`} download onClick={() => setMenu(null)}><Download aria-hidden />{tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })}</a> : null}
          {menu.status === "done" || menu.status === "failed" || menu.waits ? <button type="button" className="press pj-option text-danger" onClick={() => { if (menu.status === "done" && !sure) { setSure(true); return; } setMenu(null); void remove(menu); }}><Trash2 aria-hidden />{sure ? tx({ ru: "Точно удалить? Нажмите ещё раз", en: "Really delete? Tap again", kk: "Шынымен жою керек пе? Тағы басыңыз" }) : tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}</button> : null}
        </div>
      </HoldSheet> : null}
      <main className="wp-main"><header><WorkBack /><h1 className="isle isle--title"><span>Video Studio</span></h1></header>{body}</main>
      <div className="wd-page st-dock">
        {state && model ? (
          <form className="st-form" data-over={over || undefined} onSubmit={(event) => void send(event)}
            onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
            onDrop={(event) => { event.preventDefault(); setOver(false); slot.current = "image"; void attach([...event.dataTransfer.files]); }}>
            {from ? <p className="st-from"><span>{from.mode === "edit" ? tx({ ru: "Что изменить в видео", en: "What to change in the video", kk: "Видеода нені өзгерту керек" }) : tx({ ru: "Что будет дальше в видео", en: "What happens next in the video", kk: "Видеода әрі қарай не болады" })}: {from.job.prompt.slice(0, 60)}</span><button type="button" className="press ap-icon" onClick={() => setFrom(null)} aria-label={tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}><X aria-hidden /></button></p>
              : <div className="st-kinds" role="group" aria-label={tx({ ru: "Что создать", en: "What to create", kk: "Не жасау керек" })}>
                <button type="button" className="press" aria-pressed={kind === "clip"} onClick={() => setKind("clip")}><Clapperboard aria-hidden />{tx({ ru: "Один ролик", en: "One clip", kk: "Бір ролик" })}</button>
                <button type="button" className="press" aria-pressed={kind === "board"} onClick={() => setKind("board")}><ListVideo aria-hidden />{tx({ ru: "Раскадровка", en: "Storyboard", kk: "Сториборд" })}</button>
              </div>}
            {frames.image || frames.last || frames.refs.length ? <div className="st-images">
              {frames.image ? thumb(frames.image, label.image, () => setPictures((now) => ({ ...now, image: "" }))) : null}
              {frames.last ? thumb(frames.last, label.last, () => setPictures((now) => ({ ...now, last: "" }))) : null}
              {frames.refs.map((src, index) => thumb(src, `${tx({ ru: "Образец", en: "Reference", kk: "Үлгі" })} ${index + 1}`, () => setPictures((now) => ({ ...now, refs: now.refs.filter((_, at) => at !== index) })), `r${index}`))}
            </div> : null}
            {kind === "board" && !from && !scenes.some((text) => text.trim()) ? <div className="st-story">
              <textarea rows={2} value={story} maxLength={VIDEO_PROMPT_MAX} onChange={(event) => setStory(event.target.value)} aria-label={tx({ ru: "Вся история", en: "The whole story", kk: "Бүкіл оқиға" })} placeholder={tx({ ru: "Расскажите историю целиком, ИИ разложит её на сцены", en: "Tell the whole story, the AI will split it into scenes", kk: "Оқиғаны толық айтыңыз, ЖИ оны көріністерге бөледі" })} />
              <button type="button" className="press wp-button" disabled={improving || story.trim().length < 10} onClick={() => void split()}>{improving ? <Spinner /> : <WandSparkles aria-hidden />}{tx({ ru: "Разложить на сцены", en: "Split into scenes", kk: "Көріністерге бөлу" })}</button>
            </div> : null}
            {kind === "clip" && !from && !prompt.trim() && state.jobs.length ? <div className="st-touches" role="group" aria-label={tx({ ru: "Идеи", en: "Ideas", kk: "Идеялар" })}>{TEMPLATES.map((item) => <button key={item.id} type="button" className="press" onClick={() => apply(item)}>{item.name[lang]}</button>)}</div> : null}
            {kind === "board" && !from ? <div className="st-scenes">
              {scenes.map((text, index) => <label key={index}><span>{index + 1}</span><textarea rows={1} value={text} maxLength={VIDEO_PROMPT_MAX} aria-label={`${tx({ ru: "Сцена", en: "Scene", kk: "Көрініс" })} ${index + 1}`} placeholder={index ? tx({ ru: "Что дальше", en: "What happens next", kk: "Әрі қарай не" }) : tx({ ru: "С чего начинается", en: "How it begins", kk: "Неден басталады" })} onChange={(event) => setScenes((now) => now.map((item, at) => at === index ? event.target.value : item))} />
                {scenes.length > 2 ? <button type="button" className="press ap-icon" onClick={() => setScenes((now) => now.filter((_, at) => at !== index))} aria-label={`${tx({ ru: "Убрать сцену", en: "Remove scene", kk: "Көріністі алу" })} ${index + 1}`}><X aria-hidden /></button> : null}</label>)}
              <div>{scenes.length < BOARD_MAX ? <button type="button" className="press wp-button" onClick={() => setScenes((now) => [...now, ""])}><Plus aria-hidden className="size-4" />{tx({ ru: "Сцена", en: "Scene", kk: "Көрініс" })}</button> : null}
                {caps.first ? <label className="st-check"><input type="checkbox" checked={linked} onChange={(event) => setLinked(event.target.checked)} />{tx({ ru: "Каждая начинается там, где кончилась прошлая", en: "Each begins where the last one ended", kk: "Әрқайсысы алдыңғысы біткен жерден басталады" })}</label> : null}</div>
            </div> : <textarea ref={field} rows={2} value={prompt} maxLength={VIDEO_PROMPT_MAX} onChange={(event) => setPrompt(event.target.value)}
              aria-label={tx({ ru: "Описание видео", en: "Video description", kk: "Видео сипаттамасы" })} placeholder={tx({ ru: "Кто или что в кадре, что происходит", en: "Who or what is in frame, what happens", kk: "Кадрда кім не не бар, не болады" })}
              onPaste={(event) => { const files = [...event.clipboardData.files].filter((item) => item.type.startsWith("image/")); if (files.length) { event.preventDefault(); slot.current = "image"; void attach(files); } }}
              onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void send(); }} />}
            {presets.length ? <div className="st-touches">{presets.map((id) => <button key={id} type="button" className="press" onClick={() => setPresets((now) => now.filter((item) => item !== id))} aria-label={`${tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}: ${presetOf(id)?.name[lang]}`}>{presetOf(id)?.name[lang]}<X aria-hidden /></button>)}</div> : null}
            {locked ? <p className="st-note">{tx({ ru: "Эта модель входит в VVVion Premium.", en: "This model is included in VVVion Premium.", kk: "Бұл модель VVVion Premium құрамында." })} <Link to="/" search={{ lang, place: "shop", s: "subs" }}>{tx({ ru: "Смотреть Premium", en: "See Premium", kk: "Premium көру" })}</Link></p>
              : full ? <p className="st-note">{tx({ ru: "Следующее видео можно начать, когда будет готово одно из текущих.", en: "You can start another once one of the current videos is ready.", kk: "Ағымдағы видеолардың бірі дайын болғанда келесісін бастай аласыз." })}</p> : null}
            <div className="st-tools">
              {!from && caps.first && !frames.image ? <button type="button" className="press" onClick={() => pickFor("image")}><ImagePlus aria-hidden />{label.image}</button> : null}
              {!from && caps.last && kind === "clip" && !frames.last ? <button type="button" className="press" onClick={() => pickFor("last")}><ImagePlus aria-hidden />{label.last}</button> : null}
              {!from && caps.refs > frames.refs.length ? <button type="button" className="press" onClick={() => pickFor("refs")}><Images aria-hidden />{label.refs}</button> : null}
              {kind === "clip" || from ? <button type="button" className="press" disabled={improving || prompt.trim().length < 3} onClick={() => void improve()}>{improving ? <Spinner /> : <WandSparkles aria-hidden />}{tx({ ru: "Улучшить описание", en: "Improve the words", kk: "Сипаттаманы жақсарту" })}</button> : null}
              {caps.audio ? <button type="button" className="press" aria-pressed={audio} onClick={() => setAudio(!audio)}>{audio ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}{audio ? tx({ ru: "Со звуком", en: "With sound", kk: "Дыбыспен" }) : tx({ ru: "Без звука", en: "No sound", kk: "Дыбыссыз" })}</button> : null}
              <input ref={picker} type="file" accept="image/*" hidden onChange={(event) => { void attach([...(event.target.files ?? [])]); event.target.value = ""; }} />
            </div>
            <div className="st-row">
              <button type="button" className="press st-director" aria-expanded={director} onClick={() => setDirector((now) => !now)}><SlidersHorizontal aria-hidden /><span>{tx({ ru: "Режиссёр", en: "Director", kk: "Режиссёр" })}</span></button>
              <div className="st-picks">
                <Pick label={tx({ ru: "Модель", en: "Model", kk: "Модель" })} value={model.name} options={state.models.map((item) => item.name)} onChange={setModelName} name={(value) => state.models.find((item) => item.name === value)?.displayName ?? value} />
                {from?.mode === "edit" ? null : <Pick label={tx({ ru: "Длина", en: "Length", kk: "Ұзақтығы" })} value={length} options={caps.seconds} onChange={setSeconds} name={(value) => `${value} ${tx({ ru: "с", en: "s", kk: "с" })}`} />}
                {from ? null : <><Pick label={tx({ ru: "Формат кадра", en: "Aspect ratio", kk: "Кадр пішімі" })} value={shape} options={caps.aspects} onChange={setAspect} disabled={Boolean(frames.image)} />
                <Pick label={tx({ ru: "Качество", en: "Quality", kk: "Сапа" })} value={quality} options={caps.resolutions} onChange={setResolution} /></>}
              </div>
              <button type="submit" className="press st-send" disabled={!ready} aria-label={tx({ ru: "Создать видео", en: "Create video", kk: "Видео жасау" })}>{sending ? <Spinner /> : <ArrowUp aria-hidden />}</button>
            </div>
          </form>
        ) : null}
        {director ? <Director chosen={presets} onChange={setPresets} onClose={closeDirector}>
          {caps.negative ? <label className="st-extra">{tx({ ru: "Чего не должно быть", en: "What must not be there", kk: "Не болмауы керек" })}<input className="field" value={negative} maxLength={1_000} onChange={(event) => setNegative(event.target.value)} /></label> : null}
          {caps.seed ? <label className="st-extra">{tx({ ru: "Число для повтора: одно и то же даёт похожее видео", en: "Seed: the same number gives a similar video", kk: "Қайталау саны: бірдей сан ұқсас видео береді" })}<input className="field" inputMode="numeric" value={seed} placeholder={tx({ ru: "Случайное", en: "Random", kk: "Кездейсоқ" })} onChange={(event) => setSeed(event.target.value.replace(/\D/g, "").slice(0, 10))} /></label> : null}
        </Director> : null}
        <WorkMenu section="studio" />
      </div>
    </div>
  );
}

/** Camera, lens, light and look by taps. The words for the model are added by themselves. */
function Director({ chosen, onChange, onClose, children }: { chosen: string[]; onChange: (next: string[]) => void; onClose: () => void; children?: ReactNode }) {
  const tx = useTx();
  const lang = useLang();
  const [find, setFind] = useState("");
  const [group, setGroup] = useState<(typeof PRESET_GROUPS)[number]["id"]>("camera");
  useEffect(() => pushBackLayer(onClose), [onClose]);
  const needle = find.trim().toLowerCase();
  const rows = PRESETS.filter((item) => needle ? Object.values(item.name).some((name) => name.toLowerCase().includes(needle)) : item.group === group);
  function tap(id: string) {
    const item = presetOf(id);
    if (!item) return;
    if (chosen.includes(id)) { onChange(chosen.filter((other) => other !== id)); return; }
    const single = PRESET_GROUPS.find((row) => row.id === item.group)?.single;
    const kept = single ? chosen.filter((other) => presetOf(other)?.group !== item.group) : chosen;
    if (kept.length >= 8) { toast(tx({ ru: "Больше восьми модель не удержит", en: "A model cannot hold more than eight", kk: "Модель сегізден артығын ұстай алмайды" })); return; }
    onChange([...kept, id]);
  }
  return (
    <section className="st-sheet" aria-label={tx({ ru: "Режиссёр", en: "Director", kk: "Режиссёр" })}>
      <header>
        <label className="st-search"><Search aria-hidden /><input type="search" value={find} onChange={(event) => setFind(event.target.value)} placeholder={tx({ ru: "Облёт, неон, аниме…", en: "Orbit, neon, anime…", kk: "Айналу, неон, аниме…" })} aria-label={tx({ ru: "Найти приём", en: "Find a technique", kk: "Тәсілді табу" })} /></label>
        <button type="button" className="press ap-icon" onClick={onClose} aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X aria-hidden /></button>
      </header>
      {needle ? null : <div className="st-groups" role="group">{PRESET_GROUPS.map((row) => <button key={row.id} type="button" className="press" aria-pressed={group === row.id} onClick={() => setGroup(row.id)}>{row.name[lang]}</button>)}</div>}
      <div className="st-presets">{rows.map((item) => <button key={item.id} type="button" className="press" aria-pressed={chosen.includes(item.id)} onClick={() => tap(item.id)}>{chosen.includes(item.id) ? <Check aria-hidden /> : null}{item.name[lang]}</button>)}
        {rows.length ? null : <p>{tx({ ru: "Такого приёма нет. Напишите его в описании словами.", en: "No such technique. Describe it in words.", kk: "Мұндай тәсіл жоқ. Оны сипаттамада жазыңыз." })}</p>}</div>
      {children}
    </section>
  );
}
