import * as Dialog from "@radix-ui/react-dialog";
import { starters, useForgeLibrary } from "./forge-library";
import { FolderOpen, Search, Undo2, Redo2, Maximize2, Minimize2, Trash2, ChevronDown, ArrowUp, Download, Eye, FileCode2, Plus, RotateCcw, Square, Upload, X } from "lucide-react";
import hljs from "highlight.js/lib/core";
import cssSyntax from "highlight.js/lib/languages/css";
import jsSyntax from "highlight.js/lib/languages/javascript";
import tsSyntax from "highlight.js/lib/languages/typescript";
import xmlSyntax from "highlight.js/lib/languages/xml";
import jsonSyntax from "highlight.js/lib/languages/json";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { downloadChatFile } from "@/lib/ai/chat-markdown-export";
import { streamChat } from "@/lib/ai/stream-client";
import { forgePage, replaceForgeText, forgeDiff, FORGE_SEED, forgePath, forgePreviewHtml, mergeForgeFiles, parseForgeProposal, readForgeFiles, MAX_FORGE_FILES, type ForgeFile, type ForgeProposal } from "@/lib/forge-project";
import { exportForgeZip, importForgeZip } from "@/lib/forge-archive";
import "./forge.css";
import { useLang } from "@/lib/lang";
import { listForgeModels } from "@/lib/social/admin";

const libraryText = {
  ru:{projects:"Проекты",new:"Новый проект",recent:"Недавние",history:"Диалог",draft:"Черновик",saving:"Сохранение…",saved:"На диске",error:"Ошибка диска",full:"Диск заполнен",conflict:"Файл изменён или удалён",copy:"Сохранить копию",save:"Сохранить",more:"Ещё",info:"Файлы и последние 20 запросов сохраняются на Диске. Модель получает код и недавний контекст. Не добавляй секреты.",auto:"Auto · до 4 запросов с применением правок",only:"Без запуска кода · исходник в ZIP"},
  en:{projects:"Projects",new:"New project",recent:"Recent",history:"Conversation",draft:"Draft",saving:"Saving…",saved:"On disk",error:"Disk error",full:"Disk full",conflict:"File changed or deleted",copy:"Save a copy",save:"Save",more:"More",info:"Files and the last 20 turns use your Disk. Your model receives code and recent context. Never add secrets.",auto:"Auto · apply edits in up to 4 requests",only:"Source only · download ZIP to run"},
  kk:{projects:"Жобалар",new:"Жаңа жоба",recent:"Соңғы жобалар",history:"Диалог",draft:"Нобай",saving:"Сақталуда…",saved:"Дискіде",error:"Диск қатесі",full:"Диск толды",conflict:"Файл өзгертілді немесе жойылды",copy:"Көшірмені сақтау",save:"Сақтау",more:"Тағы",info:"Файлдар мен соңғы 20 сұрау Дискіде сақталады. Модель код пен соңғы мәтінді алады. Құпия деректерді қоспаңыз.",auto:"Auto · 4 сұрауға дейін автоматты өзгерту",only:"Код іске қосылмайды · ZIP"},
};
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
hljs.registerLanguage("css", cssSyntax);
hljs.registerLanguage("javascript", jsSyntax);
hljs.registerLanguage("typescript", tsSyntax);
hljs.registerLanguage("xml", xmlSyntax);
hljs.registerLanguage("json", jsonSyntax);
const highlightLanguages: Record<string,string> = {html:"xml",svg:"xml",css:"css",js:"javascript",jsx:"javascript",ts:"typescript",tsx:"typescript",json:"json"};

const toolsCopy = {
  ru: { find:"Найти в файле", replace:"Заменить на", all:"Заменить все", next:"Далее", redo:"Повторить", tablet:"Планшет", focus:"Развернуть", exit:"Свернуть", page:"Страница", missing:"Добавь HTML-файл для просмотра", css:"Все CSS применяются по порядку файлов.", chars:"Символов в проекте" },
  en: { find:"Find in file", replace:"Replace with", all:"Replace all", next:"Next", redo:"Redo", tablet:"Tablet", focus:"Expand", exit:"Collapse", page:"Page", missing:"Add an HTML file to preview", css:"All CSS is applied in file order.", chars:"Project characters" },
  kk: { find:"Файлдан іздеу", replace:"Ауыстыру мәтіні", all:"Бәрін ауыстыру", next:"Келесі", redo:"Қайталау", tablet:"Планшет", focus:"Кеңейту", exit:"Жию", page:"Бет", missing:"Көру үшін HTML файлын қосыңыз", css:"Барлық CSS файл ретімен қолданылады.", chars:"Жобадағы таңбалар" },
};
const control = "forge-button";
const extra = {
  ru: {local:"Без сервера · локально", diff:"Дифф", rename:"Переименовать", mobile:"Моб.", desktop:"ПК", refresh:"Обновить просмотр", manual:"Ручной режим", privacy:"Проект хранится в этой вкладке. Не отправляй секреты модели."},
  en: {local:"Local · no server", diff:"Diff", rename:"Rename", mobile:"Mobile", desktop:"Desktop", refresh:"Refresh preview", manual:"Manual mode", privacy:"This project stays in this tab. Never send secrets to the model."},
  kk: {local:"Жергілікті · серверсіз", diff:"Айырма", rename:"Атын өзгерту", mobile:"Моб.", desktop:"ДК", refresh:"Көріністі жаңарту", manual:"Қолмен өңдеу", privacy:"Жоба осы қойындыда сақталады. Модельге құпия дерек жібермеңіз."},
};
function restore(key: string) {
  try { return readForgeFiles(JSON.parse(sessionStorage.getItem(key) ?? "null")); } catch { return null; }
}

export function Forge({ open, owner, onOpenChange }: { open: boolean; owner: string; onOpenChange: (open: boolean) => void }) {
  const lang = useLang();
  const t = labels[lang], stateCopy = availability[lang], ui = extra[lang];
  const storageKey = "vvvion.forge.project.v2:" + owner;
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
  const [files, setFiles] = useState(() => restore(storageKey) ?? FORGE_SEED);
  const [active, setActive] = useState("index.html");
  const [fileName, setFileName] = useState("");
  const [modelChoice, setModelChoice] = useState("");
  const [task, setTask] = useState("");
  const [view, setView] = useState<"source" | "diff" | "preview">("source");
  const copy = toolsCopy[lang];
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const [selectedPage, setSelectedPage] = useState("");
  const page = forgePage(files, selectedPage);
  const pagePath = page?.path ?? "";
  const [viewport, setViewport] = useState<"desktop" | "mobile" | "tablet">(() => typeof window !== "undefined" && window.matchMedia("(max-width: 859px)").matches ? "mobile" : "desktop");
  const [frameSize, setFrameSize] = useState({width:0,height:640});
  const [frame, setFrame] = useState<HTMLDivElement|null>(null);
  const [panel,setPanel] = useState(false);
  const [auto,setAuto] = useState(false);
  const [step,setStep] = useState(0);
  const words = libraryText[lang];
  const frameWidth = viewport === "desktop" ? 1280 : viewport === "tablet" ? 768 : 390;
  const scale = frameSize.width ? Math.min(frameSize.width / frameWidth, 1) : 1;
  const [revision, setRevision] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const [preview, setPreview] = useState("");
  const [summary, setSummary] = useState("");
  const [proposal, setProposal] = useState<ForgeProposal | null>(null);
  type Snapshot = {files: ForgeFile[]; active: string; page: string};
  const [undo, setUndo] = useState<Snapshot[]>([]);
  const [redo, setRedo] = useState<Snapshot[]>([]);
  const typing = useRef({path:"", time:0});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = useRef<AbortController | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const model = models.find(item => item.name === modelChoice)?.name ?? models[0]?.name ?? "";
  const current = files.find(file => file.path === active) ?? files[0];
  const matches = query ? current.content.split(query).length - 1 : 0;
  const total = files.reduce((sum, file) => sum + file.content.length, 0);
  const syntax = useMemo(() => {
    const language = highlightLanguages[current.path.split(".").at(-1)?.toLowerCase() ?? ""];
    if (!language) return "";
    try { return hljs.highlight(current.content, {language,ignoreIllegals:true}).value; } catch { return ""; }
  }, [current.path, current.content]);
  const [importing, setImporting] = useState(false);
  const book = useForgeLibrary(storageKey,files,next => {
    setFiles(next); setActive(next[0].path); setSelectedPage(""); setView("source");
    setSearching(false); setRenaming(false); setFileName(""); setSummary(""); setTask("");
    setError(""); setUndo([]); setRedo([]); typing.current.path=""; setPanel(false);
  });
  const locked = busy || Boolean(proposal) || importing || book.loading;
  const diskProblem = ["error","full","conflict"].includes(book.status);

  useEffect(() => () => run.current?.abort(), []);
  useEffect(() => {
    if (!frame || !open) return;
    function measure() {
      if (!frame) return;
      const width = frame.clientWidth - 20;
      const height = frame.clientHeight - 20;
      if (width > 0 && height > 0) setFrameSize(old =>
        old.width === width && old.height === height ? old : {width,height});
    }
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(frame);
    window.addEventListener("resize",measure);
    const raf = requestAnimationFrame(measure);
    return () => { cancelAnimationFrame(raf); observer?.disconnect(); window.removeEventListener("resize",measure); };
  }, [open,frame,view,expanded,revision]);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setPreview(forgePreviewHtml(files, document, pagePath)), 120);
    return () => window.clearTimeout(timer);
  }, [files, open, revision, pagePath]);

  function snapshot() {
    return {files, active:current.path, page:pagePath};
  }

  function checkpoint(isTyping = false) {
    const now = Date.now();
    if (!isTyping || typing.current.path !== current.path || now - typing.current.time > 700) {
      const before = snapshot();
      setUndo(history => [...history.slice(-39), before]);
    }
    typing.current = {path:isTyping ? current.path : "", time:now};
    setRedo([]);
  }

  function historyStep(forward = false) {
    const stack = forward ? redo : undo;
    const target = stack.at(-1);
    if (locked || !target) return;
    const before = snapshot();
    (forward ? setUndo : setRedo)(history => [...history, before]);
    (forward ? setRedo : setUndo)(stack.slice(0,-1));
    typing.current.path = "";
    setFiles(target.files);
    setActive(target.active);
    setSelectedPage(target.page);
    setRenaming(false);
    setFileName("");
    setError("");
    setSummary("");
  }

  function findNext() {
    const area = editor.current;
    if (!area || !matches) return;
    let start = current.content.indexOf(query, area.selectionEnd);
    if (start < 0) start = current.content.indexOf(query);
    area.focus();
    area.setSelectionRange(start, start + query.length);
    const lines = current.content.slice(0,start).split("\n");
    area.scrollTop = (lines.length - 1) * 21 - area.clientHeight / 2;
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) {
      ctx.font = getComputedStyle(area).font;
      area.scrollLeft = ctx.measureText(lines.at(-1) ?? "").width - area.clientWidth / 3;
    }
  }

  function replaceAll() {
    const content = replaceForgeText(current.content, query, replacement);
    if (content === null) { setError(t.limit); return; }
    if (content !== current.content) write(files.map(file => file === current ? {...file,content} : file));
  }

  function write(next: unknown, isTyping = false) {
    const checked = readForgeFiles(next);
    if (!checked) { setError(t.limit); return false; }
    checkpoint(isTyping);
    setFiles(checked);
    setError("");

    return true;
  }

  function addFile(event: FormEvent) {
    event.preventDefault();
    const path = forgePath(fileName.trim());
    if (!path || !write(renaming ? files.map(file => file.path === current.path ? {...file, path} : file) : [...files, { path, content: "" }])) { setError(t.limit); return; }
    if (/\.html$/i.test(path)) setSelectedPage(path);
    setActive(path);
    setView("source");
    setFileName("");
    setRenaming(false);
  }

  async function importProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || locked) return;
    setImporting(true);
    try {
      if (file.size > 128_000) throw new Error();
      const checked = /\.zip$/i.test(file.name)
        ? importForgeZip(new Uint8Array(await file.arrayBuffer()))
        : await file.text().then(raw => {
          if (/\.json$/i.test(file.name)) {
            try { const data = JSON.parse(raw); if (data?.version === 1 && Array.isArray(data.files)) return readForgeFiles(data.files); } catch { /* import as text */ }
          }
          return forgePath(file.name) ? readForgeFiles([{path:file.name, content:raw}]) : null;
        });
      if (!checked) throw new Error();
      await book.switchTo(file.name.replace(/\.zip$/i,"") || "Import","",checked);
    } catch { setError(t.limit); } finally { setImporting(false); }
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    const request = task.trim();
    if (!model || !request || locked || run.current) return;
    let project = files;
    let pending = "";
    const turns = book.history.slice(-4);
    const limit = auto ? 4 : 1;
    const controller = new AbortController();
    run.current = controller;
    setBusy(true);
    setError("");
    setSummary("");
    let failure = "";
    try {
      for (let index=0; index<limit; index++) {
      if (controller.signal.aborted) return;
      setStep(index+1);
      let buffer = "";
      const context = JSON.stringify({active:current.path,mode:auto ? "Auto" : "Review",step:index+1,remaining:limit-index-1,pending,
        recent:turns.slice(-4).map(turn => [turn.task.slice(0,200),turn.summary.slice(0,260)])});
      let snapshot = JSON.stringify({task:request, project, context});
      if (snapshot.length > 22000) snapshot = JSON.stringify({task:request,project});
      if (snapshot.length > 22000) throw new Error(t.limit);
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
      if (!suggested) throw new Error(t.invalid);
      const merged = suggested.files.length ? mergeForgeFiles(project,suggested.files) : project;
      if (!merged) throw new Error(t.limit);
      const turn = {task:index ? pending : request,summary:suggested.summary};
      turns.push(turn);
      if (index===0 && book.name==="Forge") book.setName(request.slice(0,42));
      book.setHistory(old => [...old.slice(-19),turn]);
      setTask("");
      if (!auto && suggested.files.length) { setProposal(suggested); setView("diff"); break; }
      setSummary(suggested.summary);
      if (JSON.stringify(merged) === JSON.stringify(project)) break;
      if (index===0) checkpoint();
      project = merged;
      setFiles(project);
      if (!suggested.next || suggested.next === pending) break;
      pending = suggested.next;
      if (index===limit-1) setTask(pending);
      }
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
    if (!next) { run.current?.abort(); void book.flush(); }
    onOpenChange(next);
  }

  function apply(path?: string) {
    if (!proposal) return;
    const selected = path ? proposal.files.filter(file => file.path === path) : proposal.files;
    if (!selected.length) return;
    const merged = mergeForgeFiles(files, selected);
    if (!merged) { setError(t.limit); return; }
    checkpoint();
    setFiles(merged);
    setSummary(proposal.summary);
    discard(path);
  }

  function discard(path?: string) {
    const remaining = path ? proposal?.files.filter(file => file.path !== path) : undefined;
    setProposal(remaining?.length && proposal ? {...proposal, files:remaining} : null);
    if (!remaining?.length) setView("source");
  }

  async function downloadZip() {
    const bytes = exportForgeZip(files);
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type:"application/zip"}));
    const link = document.createElement("a");
    link.href = url; link.download = "vvvion-forge.zip"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
  }

  const filesBar = <div className="forge-file-list">{files.map(file => (
    <button type="button" key={file.path} aria-pressed={current.path === file.path} title={file.path}
      className={control} onClick={() => { setActive(file.path); if (/\.html$/i.test(file.path)) setSelectedPage(file.path); setView("source"); setRenaming(false); setFileName(""); }}>
      <FileCode2 aria-hidden /><span>{file.path}</span>
      {proposal?.files.some(change => change.path.toLowerCase() === file.path.toLowerCase()) && <b aria-label={ui.diff}>M</b>}
    </button>
  ))}</div>;

  const exportTools = <>
    <button type="button" className={control} disabled={locked} onClick={() => importRef.current?.click()}><Upload aria-hidden />{t.import}</button>
    <button type="button" className={control} disabled={!page} onClick={() => downloadChatFile(pagePath.split("/").at(-1) || "index.html", forgePreviewHtml(files, document, pagePath), "text/html")}><Download aria-hidden />HTML</button>
    <button type="button" className={control + " forge-primary"} onClick={() => void downloadZip()}><Download aria-hidden />.zip</button>
  </>;

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[110] bg-black/65" />
        <Dialog.Content className="forge-studio" data-view={view} data-expanded={expanded}
          onMouseDown={event => {
            if (event.button === 0 && event.target instanceof Element && event.target.closest("button.forge-button")
              && document.activeElement?.matches(".forge-code textarea, .forge-search input")) event.preventDefault();
          }}
          onEscapeKeyDown={event => {
            if (panel) { event.preventDefault(); setPanel(false); }
            else if (expanded) { event.preventDefault(); setExpanded(false); }
            else if (searching) { event.preventDefault(); setSearching(false); }
          }}
          onKeyDown={event => {
            if (!(event.ctrlKey || event.metaKey) || panel || expanded || view === "diff") return;
            const key = event.key.toLowerCase();
            if (key === "f" && view === "source" && !importing && !book.loading) {
              event.preventDefault();
              setSearching(true);
              requestAnimationFrame(() => findInput.current?.select());
            }
            if (event.target === editor.current && (key === "z" || key === "y")) {
              event.preventDefault();
              historyStep(key === "y" || event.shiftKey);
            }
          }}>
          <input type="file" hidden ref={importRef} accept=".zip,.json,.html,.css,.js,.ts,.tsx,.jsx,.md,.txt,.svg" onChange={e => void importProject(e)} />
          <header className="forge-header">
            <button type="button" title={words.projects} aria-label={words.projects} className={control} aria-pressed={panel} onClick={() => {setPanel(!panel); if (!panel) void book.list();}}><FolderOpen aria-hidden /></button>
            <div className="forge-brand">
              <Dialog.Title>VVVion Forge</Dialog.Title>
              <Dialog.Description>{words[book.status]}</Dialog.Description>
            </div>
            {models.length > 0 && <select aria-label={t.model} className={control + " forge-model"} disabled={locked} value={model} onChange={e => setModelChoice(e.target.value)}>
              {models.map(item => <option key={item.name} value={item.name}>{item.displayName || item.name}{item.premiumOnly ? " · " + stateCopy.premium : ""}</option>)}
            </select>}
            <div className="forge-desktop-export">{exportTools}</div>
            <Dialog.Close className={control} aria-label={t.close}><X aria-hidden /></Dialog.Close>
          </header>
          {panel && <section className="forge-shelf">
            <header><h3>{words.projects}</h3><button type="button" className={control} aria-label={words.projects+" ×"} onClick={()=>setPanel(false)}><X aria-hidden /></button></header>
            <div className="forge-name">
              <input aria-label={words.projects} disabled={locked} value={book.name} maxLength={50} onChange={e=>book.setName(e.target.value)} />
              <button type="button" className={control} disabled={locked} onClick={()=>void book.flush(true,book.status==="conflict").then(ok=>{if(ok) void book.list();})}>{book.status==="conflict"?words.copy:words.save}</button>
            </div>
            <p>{words[book.status]} · {words.info}</p>
            <h3>{words.new}</h3>
            <div className="forge-presets">{Object.keys(starters).map(key=><button key={key} className={control} disabled={locked} onClick={()=>void book.switchTo(key)}>{key}</button>)}</div>
            <h3>{words.recent}</h3>
            {book.listError && <button className={control} onClick={()=>void book.list()}>{words.error} · {stateCopy.retry}</button>}
            {book.entries.map(entry=><button key={entry.id} className={control+" forge-entry"} disabled={locked} onClick={()=>void book.switchTo(null,entry.id)}>
              <span>{entry.name.replace(/\.forge\.json$/,"")}</span>
              <small>{new Date(entry.date).toLocaleDateString(lang)} · {Math.ceil(entry.bytes/1024)} KB</small>
            </button>)}
            {book.more && <button className={control} onClick={()=>void book.list(book.entries.length)}>{words.more}</button>}
            {book.history.length>0 && <h3>{words.history}</h3>}
            {book.history.slice().reverse().map((turn,i)=><details key={i}><summary>{turn.task}</summary><p>{turn.summary}</p></details>)}
          </section>}
          <div className="forge-workspace" inert={panel}>
            <section className="forge-files" aria-label={t.files}>
              <div className="forge-quick">
                <button className={control} disabled={locked} onClick={()=>{setPanel(true);void book.list();}}>+ {words.projects}</button>
                {Object.keys(starters).map(key=><button key={key} className={control} disabled={locked} onClick={()=>void book.switchTo(key)}>{key}</button>)}
              </div>
              <h3>{t.files} · {files.length}/{MAX_FORGE_FILES}</h3>{filesBar}
              <form className="forge-file-form" onSubmit={addFile}>
                <input aria-label={renaming ? ui.rename : t.filename} maxLength={100} placeholder={t.filename} value={fileName} onChange={e => setFileName(e.target.value)} disabled={locked || (!renaming && files.length >= MAX_FORGE_FILES)}/>
                <button className={control} aria-label={renaming ? ui.rename : t.add} disabled={locked || !fileName.trim() || (!renaming && files.length >= MAX_FORGE_FILES)}>{renaming ? "↵" : <Plus aria-hidden />}</button>
                {renaming && <button type="button" className={control} aria-label={t.discard} onClick={() => {setRenaming(false); setFileName("");}}><X aria-hidden /></button>}
              </form>
              <p className="forge-privacy">{words.info}</p>
            </section>
            <nav className="forge-tabs" aria-label={t.tag}>
                <button type="button" className={control} aria-pressed={view === "source"} onClick={() => setView("source")}>{t.source}</button>
                <button type="button" className={control} disabled={!proposal} aria-pressed={view === "diff"} onClick={() => setView("diff")}>{ui.diff}{proposal ? " (" + proposal.files.length + ")" : ""}</button>
                <button type="button" className={control + " forge-mobile-only"} aria-pressed={view === "preview"} onClick={() => setView("preview")}><Eye aria-hidden />{t.preview}</button>
            </nav>
            <section className="forge-editor">
              {view !== "diff" ? <>
                <div className="forge-file-actions">
                  <button type="button" className={control} title={copy.find} aria-label={copy.find} aria-pressed={searching} disabled={importing || book.loading} onClick={() => setSearching(value => !value)}><Search aria-hidden /></button>
                  <code title={current.path}>{current.path}</code>
                  <button type="button" className={control} disabled={locked} onClick={() => {setRenaming(true);setFileName(current.path);}}>{ui.rename}</button>
                  <button type="button" className={control} title={t.remove} aria-label={t.remove} disabled={locked || files.length < 2} onClick={() => write(files.filter(file => file.path !== current.path))}><Trash2 aria-hidden /></button>
                </div>
                {searching && <div className="forge-search">
                  <input ref={findInput} autoFocus aria-label={copy.find} placeholder={copy.find} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => {if(e.key === "Enter") findNext();}} />
                  <button type="button" className={control} aria-label={copy.next} disabled={!matches} onClick={findNext}>{matches}<ChevronDown aria-hidden /></button>
                  <input aria-label={copy.replace} placeholder={copy.replace} value={replacement} maxLength={8000} onChange={e => setReplacement(e.target.value)} />
                  <button type="button" className={control} disabled={locked || !matches} onClick={replaceAll}>{copy.all}</button>
                </div>}
                <div className="forge-source">
                  <pre aria-hidden>{current.content.split("\n").map((_, index) => index + 1).join("\n")}</pre>
                  <div className="forge-code" data-highlighted={Boolean(syntax)} key={current.path}>
                    <pre aria-hidden className="forge-highlight" dangerouslySetInnerHTML={{__html:syntax}} />
                    <textarea ref={editor} aria-label={current.path} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" maxLength={8_000} readOnly={locked} value={current.content}
                      onScroll={e => {
                        const src = e.currentTarget;
                        const highlight = src.previousElementSibling;
                        const gutter = src.parentElement?.previousElementSibling;
                        if (highlight) { highlight.scrollTop = src.scrollTop; highlight.scrollLeft = src.scrollLeft; }
                        if (gutter) gutter.scrollTop = src.scrollTop;
                      }}
                      onChange={e => write(files.map(file => file.path === current.path ? { ...file, content: e.target.value } : file), true)} />
                  </div>
                </div>
              </> : (
                <div className="forge-review">
                  <header><h3>{t.review}</h3>{proposal && <div><button type="button" className={control} onClick={() => discard()}>{t.discard}</button><button type="button" className={control + " forge-primary"} onClick={() => apply()}>{t.apply}</button></div>}</header>
                  <p role="status">{proposal?.summary || "—"}</p>
                  {proposal?.files.map(file => {
                    const previous = files.find(old => old.path.toLowerCase() === file.path.toLowerCase());
                    const diff = forgeDiff(previous?.content ?? "", file.content);
                    return <details key={file.path} open className="forge-diff-file"><summary>{file.path} <span>−{diff.removed.length} +{diff.added.length}</span></summary>
                      <pre>{diff.removed.map((line,i) => <span className="forge-del" key={"d"+i}><i>{diff.start+i}</i>− {line}{"\n"}</span>)}{diff.added.map((line,i) => <span className="forge-add" key={"a"+i}><i>{diff.start+i}</i>+ {line}{"\n"}</span>)}</pre>
                      {proposal.files.length > 1 && <footer><button type="button" className={control} onClick={() => discard(file.path)}>{t.discard}: {file.path}</button><button type="button" className={control} onClick={() => apply(file.path)}>{t.apply}: {file.path}</button></footer>}
                    </details>;
                  })}
                </div>
              )}
              <div className="forge-undo">
                <button type="button" className={control} aria-label={t.revert} title={t.revert} disabled={locked || !undo.length} onClick={() => historyStep()}><Undo2 aria-hidden /></button>
                <button type="button" className={control} aria-label={copy.redo} title={copy.redo} disabled={locked || !redo.length} onClick={() => historyStep(true)}><Redo2 aria-hidden /></button>
                <output title={copy.chars} aria-live="off">{total} / 16 000</output>
                <meter aria-label={copy.chars} value={total} min={0} max={16000} high={14400} optimum={0} />
              </div>
            </section>
            <section className="forge-preview" aria-label={t.preview}>
              <header>
                {(["mobile","tablet","desktop"] as const).map(size => (
                  <button type="button" key={size} className={control} title={size === "tablet" ? copy.tablet : ui[size]} aria-pressed={viewport === size} onClick={() => setViewport(size)}>
                    {size === "mobile" ? 390 : size === "tablet" ? 768 : 1280}
                  </button>
                ))}
                <button type="button" className={control} aria-label={ui.refresh} onClick={() => setRevision(n=>n+1)}><RotateCcw aria-hidden /></button>
                <button type="button" className={control} aria-label={expanded ? copy.exit : copy.focus} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}</button>
              </header>
              {page ? <div className="forge-address">
                {files.filter(file => /\.html$/i.test(file.path)).length > 1 ?
                  <select className={control} aria-label={copy.page} value={pagePath} onChange={e => setSelectedPage(e.target.value)}>
                    {files.filter(file => /\.html$/i.test(file.path)).map(file => <option key={file.path}>{file.path}</option>)}
                  </select> : <code>{pagePath}</code>}
                <span>{Math.round(scale * 100)}%</span>
              </div> : <p>{copy.missing}</p>}
              <div className="forge-frame" ref={setFrame}>
                {!page && <pre className="forge-fallback">{words.only}{"\n\n"}{current.content}</pre>}
                <div className="forge-viewport" hidden={!page} style={{width:frameWidth * scale,height:"100%"}}>
                  <iframe key={revision} title={t.preview} sandbox="" referrerPolicy="no-referrer" srcDoc={preview}
                    style={{width:frameWidth,height:Math.max(120, frameSize.height / scale),transform:"scale(" + scale + ")"}} />
                </div>
              </div>
              <p>{t.static} {copy.css}</p>
            </section>
            <section className="forge-prompt">
              {diskProblem && <button className={control} onClick={()=>{setPanel(true);void book.list();}}>{words[book.status]} · {words.projects}</button>}
              {summary && <p className="forge-result" role="status">{summary}</p>}
              {error && <p className="forge-result" role="alert">{error}</p>}
              {modelList.state === "loading" && <p className="forge-result" role="status">{stateCopy.busy}</p>}
              {modelList.state !== "loading" && models.length === 0 && <div className="forge-manual" aria-live="polite">
                <div><strong>{ui.manual}</strong><p>{modelList.state === "ready" ? stateCopy.empty : stateCopy.failed}</p></div>
                <button type="button" className={control} aria-label={stateCopy.retry} onClick={refresh}><RotateCcw aria-hidden /></button>
              </div>}
              {models.length > 0 && <form onSubmit={ask}>
                <button type="button" className={control+" forge-auto"} aria-label={words.auto} title={words.auto} aria-pressed={auto} disabled={locked} onClick={()=>setAuto(!auto)}>Auto</button>
                <textarea aria-label={t.task} placeholder={t.task} title={words.info} rows={2} maxLength={2_000} value={task} onChange={e => setTask(e.target.value)} disabled={locked} />
                {busy ? <button type="button" className={control} onClick={() => run.current?.abort()}><Square aria-hidden />{t.stop}</button> :
                  <button aria-label={t.run} className={control + " forge-primary"} disabled={locked || !task.trim() || !model}><ArrowUp aria-hidden /><span>{t.run}</span></button>}
              </form>}
              {auto && models.length>0 && <p className="forge-result">{words.auto}</p>}
              {busy && <p className="forge-result" role="status">{step} · {t.waiting}</p>}
            </section>
          </div>
          <footer className="forge-mobile-export">{exportTools}</footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
