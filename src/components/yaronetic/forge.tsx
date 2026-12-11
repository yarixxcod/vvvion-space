import * as Dialog from "@radix-ui/react-dialog";
import { Code2, Download, Eye, FileCode2, Flame, Plus, RotateCcw, Send, Square, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { downloadChatFile } from "@/lib/ai/chat-markdown-export";
import { streamChat } from "@/lib/ai/stream-client";
import { forgeDiff, FORGE_SEED, forgePath, forgePreviewHtml, mergeForgeFiles, parseForgeProposal, readForgeFiles, MAX_FORGE_FILES, type ForgeFile, type ForgeProposal } from "@/lib/forge-project";
import { useLang } from "@/lib/lang";
import { listForgeModels } from "@/lib/social/admin";

const labels = {
  ru: {tag:"Лаборатория кода", close:"Закрыть", model:"Модель VVVion", source:"Код", preview:"Просмотр", task:"Что изменить?", run:"Предложить правки", stop:"Остановить", waiting:"Модель готовит предложение…", files:"Файлы", add:"Новый файл", remove:"Удалить файл", import:"Импорт", export:"Проект", html:"Скачать HTML", revert:"Отменить правки", review:"Проверка правок", apply:"Применить", discard:"Отклонить", noModel:"Нет доступных моделей VVVion.", error:"Не удалось получить правки. Попробуй ещё раз.", invalid:"Модель не вернула подходящий набор правок.", limit:"Проверь путь или размер проекта. До 8 файлов, 8 тыс. символов на файл и 16 тыс. на проект.", privacy:"Файлы и история живут только во вкладке. Для ответа выбранная модель получит файлы проекта. Не добавляй секреты.", static:"Статический просмотр: без скриптов, форм и сети.", proposal:"Предложение модели", filename:"Например, src/main.ts"},
  en: {tag:"Code lab", close:"Close", model:"VVVion model", source:"Code", preview:"Preview", task:"What should change?", run:"Propose changes", stop:"Stop", waiting:"Preparing a proposal…", files:"Files", add:"New file", remove:"Remove file", import:"Import", export:"Project", html:"Download HTML", revert:"Undo changes", review:"Review changes", apply:"Apply", discard:"Reject", noModel:"No VVVion models available.", error:"Couldn't get a proposal. Try again.", invalid:"The model didn't return a usable proposal.", limit:"Check the path or project size. Up to 8 files, 8,000 characters per file and 16,000 per project.", privacy:"Files and history live in this tab only. Your selected model gets the project files. Never include secrets.", static:"Static preview: no scripts, forms, or network.", proposal:"Model proposal", filename:"For example, src/main.ts"},
  kk: {tag:"Код зертханасы", close:"Жабу", model:"VVVion моделі", source:"Код", preview:"Алдын ала қарау", task:"Нені өзгерту керек?", run:"Өзгерістер ұсыну", stop:"Тоқтату", waiting:"Ұсыныс дайындалып жатыр…", files:"Файлдар", add:"Жаңа файл", remove:"Файлды жою", import:"Импорт", export:"Жоба", html:"HTML жүктеп алу", revert:"Өзгерістерді болдырмау", review:"Өзгерістерді тексеру", apply:"Қолдану", discard:"Қабылдамау", noModel:"Қолжетімді VVVion модельдері жоқ.", error:"Ұсыныс алынбады. Қайта көріңіз.", invalid:"Модель жарамды ұсыныс қайтармады.", limit:"Жол мен жоба көлемін тексеріңіз: 8 файл, файлға 8 мың, жобаға 16 мың таңбаға дейін.", privacy:"Файлдар мен тарих тек осы қойындыда сақталады. Таңдалған модель жоба файлдарын алады. Құпия деректерді қоспаңыз.", static:"Статикалық көрініс: скрипттер, пішіндер және желі өшірулі.", proposal:"Модельдің ұсынысы", filename:"Мысалы, src/main.ts"},
};

const availability = {
  ru: { empty: "В Forge пока нет доступных моделей", hint: "Список появится, когда администратор настроит и включит модель для студии. Пока можно редактировать файлы и смотреть результат вручную.", busy: "Проверяю доступные модели…", failed: "Не удалось загрузить модели Forge", retry: "Проверить снова", premium: "Premium" },
  en: { empty: "No models available in Forge yet", hint: "No models are enabled for the studio. You can still edit and preview your files manually.", busy: "Checking available models…", failed: "Couldn't load Forge models", retry: "Check again", premium: "Premium" },
  kk: { empty: "Forge ішінде әзірге қолжетімді модель жоқ", hint: "Студия үшін ешбір модель қосылмаған. Файлдарды қолмен өңдеп, алдын ала көре аласыз.", busy: "Қолжетімді модельдер тексерілуде…", failed: "Forge модельдерін жүктеу мүмкін болмады", retry: "Қайта тексеру", premium: "Premium" },
};
type Model = Awaited<ReturnType<typeof listForgeModels>>[number];
const control = "press inline-flex min-h-10 items-center gap-2 rounded-xl border border-line px-3 text-sm disabled:opacity-40";

export function Forge({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const lang = useLang();
  const t = labels[lang], stateCopy = availability[lang];
  const [modelList, setModelList] = useState<{ state: "loading" | "ready" | "error"; rows: Model[] }>({state:"loading",rows:[]});
  const checkVersion = useRef(0);
  const refresh = useCallback(() => {
    const version = ++checkVersion.current;
    setModelList({ state: "loading", rows: [] });
    void listForgeModels().then(
      rows => { if (checkVersion.current === version) setModelList({state:"ready", rows}); },
      () => { if (checkVersion.current === version) setModelList({state:"error", rows:[]}); },
    );
  }, []);
  const invalidate = useCallback(() => { checkVersion.current++; }, []);
  useEffect(() => {
    if (open) refresh();
    return invalidate;
  }, [open, refresh, invalidate]);
  const models = modelList.rows;
  const [files, setFiles] = useState(FORGE_SEED);
  const [active, setActive] = useState("index.html");
  const [fileName, setFileName] = useState("");
  const [modelChoice, setModelChoice] = useState("");
  const [task, setTask] = useState("");
  const [view, setView] = useState<"source" | "preview">("source");
  const [preview, setPreview] = useState("");
  const [summary, setSummary] = useState("");
  const [proposal, setProposal] = useState<ForgeProposal | null>(null);
  const [undo, setUndo] = useState<ForgeFile[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = useRef<AbortController | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const model = models.find(item => item.name === modelChoice)?.name ?? models[0]?.name ?? "";
  const current = files.find(file => file.path === active) ?? files[0];
  const locked = busy || Boolean(proposal);

  useEffect(() => () => run.current?.abort(), []);
  useEffect(() => {
    if (!open || view !== "preview") return;
    const timer = window.setTimeout(() => setPreview(forgePreviewHtml(files, document)), 100);
    return () => window.clearTimeout(timer);
  }, [files, open, view]);

  function write(next: unknown) {
    const checked = readForgeFiles(next);
    if (!checked) { setError(t.limit); return false; }
    setFiles(checked);
    setError("");
    setUndo(null);
    return true;
  }

  function addFile(event: FormEvent) {
    event.preventDefault();
    const path = forgePath(fileName.trim());
    if (!path || !write([...files, { path, content: "" }])) { setError(t.limit); return; }
    setActive(path);
    setView("source");
    setFileName("");
  }

  async function importProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || locked) return;
    try {
      if (file.size > 128_000) throw new Error();
      const data = JSON.parse(await file.text());
      const checked = data?.version === 1 ? readForgeFiles(data.files) : null;
      if (!checked || !write(checked)) throw new Error();
      setActive(checked[0].path);
      setSummary("");
    } catch { setError(t.limit); }
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    const request = task.trim();
    if (!model || !request || locked || run.current) return;
    const snapshot = JSON.stringify({ task: request, project: files });
    if (snapshot.length > 22_000) { setError(t.limit); return; }
    const controller = new AbortController();
    run.current = controller;
    setBusy(true);
    setError("");
    setSummary("");
    let buffer = "", failure = "";
    try {
      await streamChat({
        scope: "forge", kind: "builtin", baseUrl: "", apiKey: "", extraHeaders: [], chatPath: "",
        model, messages: [{ role: "user", content: snapshot }],
        systemPrompt: "", temperature: 0, maxTokens: null,
      }, {
        signal: controller.signal,
        onDelta: (delta) => {
          buffer += delta;
          if (buffer.length > 110_000) { failure = t.invalid; controller.abort(); }
        },
        onUsage: () => {},
        onError: (message) => { failure = message || t.error; },
      });
      if (failure) throw new Error(failure);
      if (controller.signal.aborted) return;
      const suggested = parseForgeProposal(buffer);
      if (!suggested || (suggested.files.length > 0 && !mergeForgeFiles(files, suggested.files))) throw new Error(t.invalid);
      if (suggested.files.length) setProposal(suggested);
      else setSummary(suggested.summary);
      setTask("");
    } catch (caught) {
      if (!controller.signal.aborted || failure) {
        setError(failure || (caught instanceof Error ? caught.message : t.error));
        // Revocation may happen while a studio tab is already open.
        refresh();
      }
    } finally {
      if (run.current === controller) {
        run.current = null;
        setBusy(false);
      }
    }
  }

  function changeOpen(next: boolean) {
    if (!next) run.current?.abort();
    onOpenChange(next);
  }

  function apply() {
    if (!proposal) return;
    const merged = mergeForgeFiles(files, proposal.files);
    if (!merged) { setError(t.limit); return; }
    setUndo(files);
    setFiles(merged);
    setSummary(proposal.summary);
    setProposal(null);
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[110] bg-black/65" />
        <Dialog.Content className="fixed inset-0 z-[111] flex min-h-0 flex-col overflow-auto bg-bg p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:inset-[3vh_3vw] sm:rounded-3xl sm:border sm:border-line sm:p-5">
          <header className="mb-3 flex flex-wrap items-center gap-2">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-elev"><Flame className="size-5" aria-hidden /></span>
            <div className="mr-auto"><Dialog.Title className="text-xl font-semibold">VVVion Forge</Dialog.Title><Dialog.Description className="text-xs text-muted">{t.tag}</Dialog.Description></div>
            {models.length > 0 && <label className="max-w-full text-xs text-muted">{t.model}
              <select className="ml-2 max-w-48 rounded-xl border border-line bg-elev p-2 text-fg" disabled={locked || !models.length} value={model} onChange={e => setModelChoice(e.target.value)}>
                {models.map(item => <option key={item.name} value={item.name}>{item.displayName || item.name}{item.premiumOnly ? " · " + stateCopy.premium : ""}</option>)}
              </select>
            </label>}
            <Dialog.Close className={control} aria-label={t.close}><X className="size-4" aria-hidden /></Dialog.Close>
          </header>
          <div className="grid min-h-64 flex-1 grid-cols-1 gap-2 lg:grid-cols-[12rem_1fr]">
            <section aria-label={t.files} className="min-w-0 rounded-2xl border border-line bg-elev p-2">
              <p className="p-2 text-sm font-semibold">{t.files}</p>
              <div className="flex gap-1 overflow-x-auto lg:flex-col">{files.map(file => (
                <button type="button" key={file.path} aria-pressed={current.path === file.path} title={file.path}
                  className={control + " shrink-0 text-left aria-pressed:bg-fg aria-pressed:text-bg"}
                  onClick={() => { setActive(file.path); setView("source"); }}>
                  <FileCode2 className="size-4 shrink-0" aria-hidden /><span className="max-w-[10rem] truncate">{file.path}</span>
                </button>
              ))}</div>
              <form className="mt-2 flex gap-1" onSubmit={addFile}>
                <input aria-label={t.filename} maxLength={100} className="min-w-0 flex-1 rounded-xl border border-line bg-bg p-2 text-xs" placeholder={t.filename} value={fileName} onChange={e => setFileName(e.target.value)} disabled={locked || files.length >= MAX_FORGE_FILES}/>
                <button className={control} aria-label={t.add} disabled={locked || !fileName.trim() || files.length >= MAX_FORGE_FILES}><Plus className="size-4" aria-hidden /></button>
              </form>
            </section>
            <section className="flex min-h-0 min-w-0 flex-col rounded-2xl border border-line bg-elev">
              <div className="flex flex-wrap items-center gap-1 border-b border-line p-2">
                <button type="button" className={control + " aria-pressed:bg-fg aria-pressed:text-bg"} aria-pressed={view === "source"} onClick={() => setView("source")}><Code2 className="size-4" aria-hidden />{t.source}</button>
                <button type="button" className={control + " aria-pressed:bg-fg aria-pressed:text-bg"} aria-pressed={view === "preview"} onClick={() => setView("preview")}><Eye className="size-4" aria-hidden />{t.preview}</button>
                <button type="button" className={control} disabled={locked || files.length < 2} onClick={() => write(files.filter(file => file.path !== current.path))}>{t.remove}</button>
                {undo && <button type="button" className={control} disabled={locked} onClick={() => {setFiles(undo);setUndo(null);}}><RotateCcw className="size-4" aria-hidden />{t.revert}</button>}
              </div>
              {view === "source" ? (
                <textarea aria-label={current.path} spellCheck={false} maxLength={8_000}
                  className="min-h-40 w-full flex-1 resize-none bg-transparent p-3 font-mono text-sm leading-relaxed"
                  readOnly={locked} value={current.content}
                  onChange={e => write(files.map(file => file.path === current.path ? { ...file, content: e.target.value } : file))} />
              ) : (
                <><p className="px-3 py-1 text-xs text-muted">{t.static}</p><iframe title={t.preview} sandbox="" referrerPolicy="no-referrer" srcDoc={preview} className="min-h-40 w-full flex-1 rounded-b-2xl bg-white" /></>
              )}
            </section>
          </div>
          {proposal && (
            <section aria-label={t.review} className="my-2 max-h-[45vh] shrink-0 overflow-auto rounded-2xl border border-line bg-elev p-3">
              <h3 className="mb-1 text-sm font-semibold">{t.review}</h3><p className="whitespace-pre-wrap break-words text-sm">{proposal.summary}</p>
              {proposal.files.map(file => {
                const previous = files.find(old => old.path.toLowerCase() === file.path.toLowerCase());
                const diff = forgeDiff(previous?.content ?? "", file.content);
                return <details key={file.path} className="mt-2 rounded-xl border border-line p-2"><summary className="cursor-pointer text-sm">{file.path} · −{diff.removed.length} +{diff.added.length}</summary><pre className="mt-2 overflow-auto text-xs leading-relaxed">@@ {diff.start} @@{"\n"}{diff.removed.map(line => "− " + line + "\n")}{diff.added.map(line => "+ " + line + "\n")}</pre></details>;
              })}
              <div className="mt-2 flex gap-2"><button type="button" className={control + " bg-fg text-bg"} onClick={apply}>{t.apply}</button><button type="button" className={control} onClick={() => setProposal(null)}>{t.discard}</button></div>
            </section>
          )}
          {summary && <p className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line p-2 text-sm" role="status">{summary}</p>}
          {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
          {modelList.state === "loading" && <p className="mt-2 rounded-2xl border border-line bg-elev p-3 text-sm text-muted" role="status">{stateCopy.busy}</p>}
          {modelList.state !== "loading" && models.length === 0 && (
            <section className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-elev p-3" aria-live="polite">
              <div>
                <p className="text-sm font-semibold">{modelList.state === "ready" ? stateCopy.empty : stateCopy.failed}</p>
                {modelList.state === "ready" && <p className="mt-1 text-xs text-muted">{stateCopy.hint}</p>}
              </div>
              <button type="button" className={control} onClick={refresh}><RotateCcw className="size-4" aria-hidden />{stateCopy.retry}</button>
            </section>
          )}
          {models.length > 0 && <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={ask}>
            <textarea aria-label={t.task} placeholder={t.task} rows={2} maxLength={2_000}
              className="min-w-[12rem] flex-1 resize-none rounded-xl border border-line bg-elev p-2 text-sm" value={task} onChange={e => setTask(e.target.value)} disabled={locked} />
            {busy ? <button type="button" className={control} onClick={() => run.current?.abort()}><Square className="size-4" aria-hidden />{t.stop}</button> :
              <button className={control + " bg-fg text-bg"} disabled={locked || !task.trim() || !model}><Send className="size-4" aria-hidden />{t.run}</button>}
          </form>}
          {busy && <p className="mt-1 text-xs text-muted" role="status">{t.waiting}</p>}
          <footer className="mt-2 flex flex-wrap items-center gap-1">
            <input type="file" hidden ref={importRef} accept=".json,application/json" onChange={e => void importProject(e)} />
            <button type="button" className={control} disabled={locked} onClick={() => importRef.current?.click()}><Upload className="size-4" aria-hidden />{t.import}</button>
            <button type="button" className={control} onClick={() => downloadChatFile("vvvion-forge.json", JSON.stringify({ version: 1, files }, null, 2), "application/json")}><Download className="size-4" aria-hidden />{t.export}</button>
            <button type="button" className={control} disabled={!files.some(file => file.path === "index.html")} onClick={() => downloadChatFile("index.html", forgePreviewHtml(files, document), "text/html")}><Download className="size-4" aria-hidden />{t.html}</button>
            <p className="py-2 text-xs text-muted">{t.privacy}</p>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
