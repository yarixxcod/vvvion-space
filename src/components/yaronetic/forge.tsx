import hljs from "highlight.js/lib/core";
import cssSyntax from "highlight.js/lib/languages/css";
import jsSyntax from "highlight.js/lib/languages/javascript";
import jsonSyntax from "highlight.js/lib/languages/json";
import tsSyntax from "highlight.js/lib/languages/typescript";
import xmlSyntax from "highlight.js/lib/languages/xml";
import { ArrowUp, ChevronDown, ChevronLeft, Download, FileCode2, FolderOpen, Maximize2, Minimize2, MoreHorizontal, Pencil, Plus, Redo2, RotateCcw, Search, Shapes, Square, Trash2, Undo2, Upload, X } from "lucide-react";
import { pushBackLayer } from "@/lib/app-back";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { downloadChatFile } from "@/lib/ai/chat-markdown-export";
import { exportForgeZip, importForgeZip } from "@/lib/forge-archive";
import {
  FORGE_SEED, FORGE_STARTERS, MAX_FORGE_FILE, MAX_FORGE_FILES, MAX_FORGE_PROJECT, forgeBundle, forgeDiff, forgeLink, forgePage, forgePath, forgePreview,
  mergeForgeFiles, readForgeFiles, replaceForgeText, type ForgeFile, type ForgeProposal,
} from "@/lib/forge-project";
import { useLang } from "@/lib/lang";
import { closeProposal, readForge, startForge, stopForge, type ForgeRunView } from "@/lib/social/forge-runs";
import { listForgeModels } from "@/lib/social/admin";
import { useForgeLibrary } from "./forge-library";
import { FORGE_IDEAS, FORGE_TASK_KEY, FORGE_TEXT } from "./forge-text";
import { Spinner } from "./spinner";
import "./forge.css";

hljs.registerLanguage("css", cssSyntax);
hljs.registerLanguage("javascript", jsSyntax);
hljs.registerLanguage("typescript", tsSyntax);
hljs.registerLanguage("xml", xmlSyntax);
hljs.registerLanguage("json", jsonSyntax);
const LANGUAGES: Record<string, string> = { html: "xml", svg: "xml", css: "css", js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", json: "json" };

type Model = Awaited<ReturnType<typeof listForgeModels>>[number];
type View = "talk" | "preview" | "code" | "diff";
/** How an answer of the model reaches the project. */
type Way = "now" | "review" | "auto";
type Snapshot = { files: ForgeFile[]; active: string; page: string };
const WAYS: readonly Way[] = ["now", "review", "auto"];
const WAY_KEY = "vvvion.forge.way";
const WIDTHS = { phone: 390, tablet: 768, desktop: 1280 } as const;
/** The server names the reason by a word when it is ours, and by a sentence when the provider said it. */
function forgeProblem(reason: string, t: (typeof FORGE_TEXT)["ru"]): string {
  return reason === "invalid" ? t.invalid : reason === "limit" ? t.limit : reason === "full" ? t.disk.full : reason === "time" ? t.late : reason && reason !== "error" && reason !== "missing" ? reason : t.error;
}

function restore(key: string) {
  try { return readForgeFiles(JSON.parse(sessionStorage.getItem(key) ?? "null")); } catch { return null; }
}
const isPage = (path: string) => /\.html$/i.test(path);

export function Forge({ owner, onClose, openId, wish, dock }: { owner: string; onClose: () => void; /** A project to open, for example from its artifact. */ openId?: string; /** What a new project should become. */ wish?: string; dock?: ReactNode }) {
  const lang = useLang();
  const t = FORGE_TEXT[lang];
  const storageKey = "vvvion.forge.project.v2:" + owner;

  const [modelList, setModelList] = useState<{ state: "loading" | "ready" | "error"; rows: Model[] }>({ state: "loading", rows: [] });
  const checkVersion = useRef(0);
  const refresh = useCallback(() => {
    const version = ++checkVersion.current;
    setModelList((now) => ({ state: "loading", rows: now.rows }));
    void listForgeModels().then(
      (rows) => { if (checkVersion.current === version) setModelList({ state: "ready", rows }); },
      () => { if (checkVersion.current === version) setModelList({ state: "error", rows: [] }); },
    );
  }, []);
  useEffect(() => {
    refresh();
    return () => { checkVersion.current += 1; };
  }, [refresh]);
  const models = modelList.rows;
  const [modelChoice, setModelChoice] = useState("");
  const model = models.find((item) => item.name === modelChoice)?.name ?? models[0]?.name ?? "";

  const [files, setFiles] = useState(() => restore(storageKey) ?? FORGE_SEED);
  const [active, setActive] = useState("index.html");
  const [view, setView] = useState<View>("talk");
  const [selectedPage, setSelectedPage] = useState("");
  const [task, setTask] = useState(() => {
    try { const text = sessionStorage.getItem(FORGE_TASK_KEY) ?? ""; sessionStorage.removeItem(FORGE_TASK_KEY); return text.slice(0, 2_000); } catch { return ""; }
  });
  const [way, setWay] = useState<Way>(() => { try { return WAYS.find((item) => item === localStorage.getItem(WAY_KEY)) ?? "now"; } catch { return "now"; } });
  const [proposal, setProposal] = useState<ForgeProposal | null>(null);
  const [undo, setUndo] = useState<Snapshot[]>([]);
  const [redo, setRedo] = useState<Snapshot[]>([]);
  const typing = useRef({ path: "", time: 0 });
  const [error, setError] = useState("");
  const [pageErrors, setPageErrors] = useState<string[]>([]);
  const [run, setRun] = useState<ForgeRunView | null>(null);
  const [starting, setStarting] = useState("");
  const [importing, setImporting] = useState(false);
  const [panel, setPanel] = useState(false);
  const [menu, setMenu] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [naming, setNaming] = useState<"add" | "rename" | null>(null);
  const [fileName, setFileName] = useState("");
  const [revision, setRevision] = useState(0);
  const editor = useRef<HTMLTextAreaElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const talkEnd = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const book = useForgeLibrary(storageKey, files, (next) => {
    setFiles(next); setActive(next[0]!.path); setSelectedPage(""); setProposal(null); setPageErrors([]);
    setSearching(false); setNaming(null); setFileName(""); setError(""); setUndo([]); setRedo([]); typing.current.path = ""; setPanel(false);
  });
  const working = run && (run.status === "queued" || run.status === "running") ? run : null;
  const live = working ? { task: working.task, step: Math.min(working.steps, working.step + 1), steps: working.steps, writing: working.writing } : starting ? { task: starting, step: 1, steps: 1, writing: [] as string[] } : null;
  const busy = Boolean(live);
  const locked = busy || Boolean(proposal) || importing || book.loading;
  const current = files.find((file) => file.path === active) ?? files[0]!;
  const page = forgePage(files, selectedPage);
  const pagePath = page?.path ?? "";
  const total = files.reduce((sum, file) => sum + file.content.length, 0);
  const matches = query ? current.content.split(query).length - 1 : 0;
  const diskProblem = ["error", "full", "conflict"].includes(book.status);

  const opened = useRef("");
  const { switchTo } = book;
  useEffect(() => {
    if (!openId || opened.current === openId) return;
    opened.current = openId;
    if (openId !== book.id) void switchTo(null, openId);
  }, [openId, book.id, switchTo]);
  const wished = useRef(false);
  useEffect(() => {
    if (!wish || openId || wished.current) return;
    wished.current = true;
    // What was open is saved and stays among the projects.
    if (book.id || book.history.length) void switchTo(wish.replace(/\s+/g, " ").slice(0, 40).trim(), "", FORGE_SEED).then(() => setTask(wish));
    else setTask(wish);
    setView("talk");
  }, [wish, openId, book.id, book.history.length, switchTo]);
  useEffect(() => { talkEnd.current?.scrollIntoView({ block: "end" }); }, [book.history.length, run, starting, proposal, error, view]);

  // Colouring a long file on every letter is slow on phones: the text itself never waits for it.
  const coloured = useDeferredValue(current);
  const syntax = useMemo(() => {
    const language = LANGUAGES[coloured.path.split(".").at(-1)?.toLowerCase() ?? ""];
    if (!language) return "";
    try { return hljs.highlight(coloured.content, { language, ignoreIllegals: true }).value; } catch { return ""; }
  }, [coloured]);
  const numbers = useMemo(() => Array.from({ length: current.content.split("\n").length }, (_, index) => index + 1).join("\n"), [current.content]);

  // ---- running page
  const [preview, setPreview] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => { setPageErrors([]); setPreview(forgePreview(files, pagePath)); }, busy ? 50 : 350);
    return () => window.clearTimeout(timer);
  }, [files, revision, pagePath, busy]);
  useEffect(() => {
    function heard(event: MessageEvent) {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const said = event.data as { forge?: unknown; text?: unknown } | null;
      if (!said || typeof said.text !== "string") return;
      const text = said.text.slice(0, 400);
      if (said.forge === "error") setPageErrors((now) => now.includes(text) || now.length >= 5 ? now : [...now, text]);
      if (said.forge === "page") { const next = forgeLink(files, pagePath, text); if (next) setSelectedPage(next); }
    }
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [files, pagePath]);

  const [viewport, setViewport] = useState<keyof typeof WIDTHS>(() => typeof window !== "undefined" && window.matchMedia("(max-width: 63.99rem)").matches ? "phone" : "desktop");
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!frame) return;
    const measure = () => setFrameSize((old) => old.width === frame.clientWidth && old.height === frame.clientHeight ? old : { width: frame.clientWidth, height: frame.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame]);
  const frameWidth = WIDTHS[viewport];
  const scale = frameSize.width ? Math.min(frameSize.width / frameWidth, 1) : 1;

  // ---- editing
  const snapshot = (): Snapshot => ({ files, active: current.path, page: pagePath });
  function checkpoint(isTyping = false) {
    const now = Date.now();
    if (!isTyping || typing.current.path !== current.path || now - typing.current.time > 700) {
      const before = snapshot();
      setUndo((history) => [...history.slice(-39), before]);
    }
    typing.current = { path: isTyping ? current.path : "", time: now };
    setRedo([]);
  }
  function historyStep(forward = false) {
    const stack = forward ? redo : undo;
    const target = stack.at(-1);
    if (locked || !target) return;
    const before = snapshot();
    (forward ? setUndo : setRedo)((history) => [...history, before]);
    (forward ? setRedo : setUndo)(stack.slice(0, -1));
    typing.current.path = "";
    setFiles(target.files);
    setActive(target.active);
    setSelectedPage(target.page);
    setNaming(null);
    setError("");
  }
  function write(next: unknown, isTyping = false) {
    const checked = readForgeFiles(next);
    if (!checked) { setError(t.limit); return false; }
    checkpoint(isTyping);
    setFiles(checked);
    setError("");
    return true;
  }
  function openFile(path: string) {
    setActive(path);
    if (isPage(path)) setSelectedPage(path);
    setNaming(null);
    setFileName("");
    setView("code");
  }
  function nameFile(event: FormEvent) {
    event.preventDefault();
    const path = forgePath(fileName.trim());
    const done = path && write(naming === "rename" ? files.map((file) => file.path === current.path ? { ...file, path } : file) : [...files, { path, content: "" }]);
    if (!path || !done) { setError(t.limit); return; }
    openFile(path);
  }
  function findNext() {
    const area = editor.current;
    if (!area || !matches) return;
    let start = current.content.indexOf(query, area.selectionEnd);
    if (start < 0) start = current.content.indexOf(query);
    area.focus();
    area.setSelectionRange(start, start + query.length);
    const lines = current.content.slice(0, start).split("\n");
    area.scrollTop = (lines.length - 1) * 21 - area.clientHeight / 2;
    const context = document.createElement("canvas").getContext("2d");
    if (context) {
      context.font = getComputedStyle(area).font;
      area.scrollLeft = context.measureText(lines.at(-1) ?? "").width - area.clientWidth / 3;
    }
  }
  function replaceAll() {
    const content = replaceForgeText(current.content, query, replacement);
    if (content === null) { setError(t.limit); return; }
    if (content !== current.content) write(files.map((file) => file === current ? { ...file, content } : file));
  }

  // ---- files in and out
  async function importProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setMenu(false);
    if (!file || locked) return;
    setImporting(true);
    try {
      if (file.size > 400_000) throw new Error();
      const checked = /\.zip$/i.test(file.name)
        ? importForgeZip(new Uint8Array(await file.arrayBuffer()))
        : await file.text().then((raw) => {
          if (/\.json$/i.test(file.name)) {
            try { const data = JSON.parse(raw); if (data?.version === 1 && Array.isArray(data.files)) return readForgeFiles(data.files); } catch { /* import as text */ }
          }
          return forgePath(file.name) ? readForgeFiles([{ path: file.name, content: raw }]) : null;
        });
      if (!checked) throw new Error();
      await book.switchTo(file.name.replace(/\.zip$/i, "") || "Import", "", checked);
      setView(forgePage(checked) ? "preview" : "code");
    } catch { setError(t.limit); setView("talk"); } finally { setImporting(false); }
  }
  const fileBase = book.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "forge";
  function downloadZip() {
    const url = URL.createObjectURL(new Blob([new Uint8Array(exportForgeZip(files))], { type: "application/zip" }));
    const link = document.createElement("a");
    link.href = url; link.download = `${fileBase}.zip`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
    setMenu(false);
  }
  function downloadPage() {
    downloadChatFile(`${fileBase}.html`, forgeBundle(files, pagePath), "text/html");
    setMenu(false);
  }

  // ---- the model: it works on the server, this page only shows how it goes
  const project = book.id;
  const { pull } = book;
  const seen = useRef({ id: "", rev: -1, step: 0 });
  const undone = useRef("");
  const kept = useRef({ files, active: current.path, page: pagePath });
  kept.current = { files, active: current.path, page: pagePath };
  const follow = useCallback(async (next: ForgeRunView | null) => {
    if (!next) { setRun(null); return; }
    const before = seen.current;
    if (before.id === next.id && before.rev === next.rev) return;
    const fresh = before.id !== next.id;
    seen.current = { id: next.id, rev: next.rev, step: next.step };
    const over = next.status !== "queued" && next.status !== "running";
    if (fresh || next.step !== before.step || over) {
      const was = kept.current;
      const files = await pull().catch(() => null);
      if (files && JSON.stringify(files) !== JSON.stringify(was.files)) {
        // One "undo" takes back everything a request has done, also after several steps.
        if (undone.current !== next.id) setUndo((history) => [...history.slice(-39), was]);
        undone.current = next.id;
        setRedo([]);
        typing.current.path = "";
        setFiles(files);
        if (forgePage(files) && (next.step > 0 || over) && next.way !== "review") setView((now) => (now === "talk" ? "preview" : now));
      }
    }
    setRun(next);
    if (over) {
      setProposal(next.proposal);
      if (next.proposal) setView("talk");
      if (next.status === "done" && next.pending && !fresh) setTask((now) => now || next.pending);
      if (next.status === "failed" && !fresh) { setError(forgeProblem(next.error, t)); setView("talk"); refresh(); }
      else if (next.status === "failed" && Date.now() - next.at < 6 * 60 * 60_000 && !next.step) { setError(forgeProblem(next.error, t)); setTask((now) => now || next.task); }
    }
  }, [pull, refresh, t]);
  // A project opened again, on any device, finds its work where it is now.
  useEffect(() => {
    if (!project) { setRun(null); return; }
    let gone = false;
    let timer = 0;
    const look = async () => {
      window.clearTimeout(timer);
      if (gone || document.hidden) return;
      const next = await readForge({ data: { project } }).catch(() => undefined);
      if (gone) return;
      if (next !== undefined) await follow(next);
      const live = next === undefined || next?.status === "running" || next?.status === "queued";
      if (!gone && live) timer = window.setTimeout(() => void look(), next === undefined ? 4_000 : 1_400);
    };
    const back = () => { if (!document.hidden) void look(); };
    void look();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => { gone = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", back); window.removeEventListener("online", back); };
  }, [project, follow, run?.id]);

  async function ask(request: string, mode: Way = way) {
    const wanted = request.trim();
    if (!model || !wanted || locked) return;
    setError("");
    setTask("");
    setStarting(wanted);
    setView((now) => (now === "talk" || now === "preview" ? now : "talk"));
    try {
      const id = await book.settle();
      if (!id) throw new Error(t.disk.error);
      const next = await startForge({ data: { project: id, task: wanted, model, way: mode, lang, active: current.path } });
      seen.current = { id: next.id, rev: next.rev, step: 0 };
      setProposal(null);
      setRun(next);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : t.error);
      setTask((now) => now || wanted);
      setView("talk");
      refresh();
    } finally { setStarting(""); }
  }
  function stopRun() {
    if (!run) return;
    const { task: words, step } = run;
    void stopForge({ data: { project: run.project } }).then(() => readForge({ data: { project: run.project } })).then(follow).catch(() => setError(t.error));
    if (!step) setTask((now) => now || words);
  }
  function apply(path?: string) {
    if (!proposal) return;
    const selected = path ? proposal.files.filter((file) => file.path === path) : proposal.files;
    const merged = mergeForgeFiles(files, selected);
    if (!merged) { setError(t.limit); return; }
    checkpoint();
    setFiles(merged);
    discard(path, forgePage(merged) ? "preview" : "code");
  }
  function discard(path?: string, next: View = "talk") {
    const remaining = path ? proposal?.files.filter((file) => file.path !== path) : undefined;
    setProposal(remaining?.length && proposal ? { ...proposal, files: remaining } : null);
    // Answered here: it does not come back on another device.
    if (!remaining?.length && run?.proposal) { setRun({ ...run, proposal: null }); void closeProposal({ data: { id: run.id } }).catch(() => undefined); }
    if (!remaining?.length) setView(next);
  }
  function closeStudio() {
    void book.flush();
    onClose();
  }
  // The back gesture of the phone does one step: it closes what is open, then leads to the projects, and never leaves the app.
  const drop = useRef(() => undefined as void);
  const back = useRef(() => undefined as void);
  back.current = () => {
    if (expanded) setExpanded(false);
    else if (menu) setMenu(false);
    else if (panel) setPanel(false);
    else { closeStudio(); return; }
    drop.current = pushBackLayer(() => back.current());
  };
  useEffect(() => {
    drop.current = pushBackLayer(() => back.current());
    return () => drop.current();
  }, []);

  const tab = (id: View, label: string, extra?: ReactNode) => (
    <button type="button" key={id} className="press" aria-pressed={view === id} data-tab={id} onClick={() => setView(id)}>{label}{extra}</button>
  );
  const pages = files.filter((file) => isPage(file.path));
  const status = t.status[book.status];
  // Beside the conversation on wide screens there is always something to look at.
  const stage: View = view === "talk" ? (page ? "preview" : "code") : view;

  return (
    <main className="fg" aria-labelledby="forge-title" data-view={view} data-stage={stage} data-expanded={expanded || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          const layer = panel ? () => setPanel(false) : menu ? () => setMenu(false) : expanded ? () => setExpanded(false) : searching ? () => setSearching(false) : null;
          if (layer) { event.preventDefault(); layer(); }
          return;
        }
        if (!(event.ctrlKey || event.metaKey) || panel || expanded) return;
        const key = event.key.toLowerCase();
        if (key === "f" && stage === "code" && !importing && !book.loading) {
          event.preventDefault();
          setSearching(true);
          requestAnimationFrame(() => findInput.current?.select());
        }
        if (event.target === editor.current && (key === "z" || key === "y")) { event.preventDefault(); historyStep(key === "y" || event.shiftKey); }
      }}>
      <input type="file" hidden ref={importRef} accept=".zip,.json,.html,.css,.js,.ts,.tsx,.jsx,.md,.txt,.svg" onChange={(event) => void importProject(event)} />

      <header className="fg-head">
        {dock ? <button type="button" className="press fg-icon fg-back" aria-label={lang === "en" ? "Back to projects" : lang === "kk" ? "Жобаларға оралу" : "Назад к проектам"} onClick={closeStudio}><ChevronLeft aria-hidden /></button> : null}
        <button type="button" className="press fg-icon" title={t.projects} aria-label={t.projects} aria-expanded={panel} onClick={() => { setPanel(!panel); setMenu(false); if (!panel) void book.list(); }}><FolderOpen aria-hidden /></button>
        <div className="fg-title">
          <h1 id="forge-title">Forge</h1>
          <p data-problem={diskProblem || undefined}><span>{book.name}</span> {status}</p>
        </div>
        <button type="button" className="press fg-icon" aria-label={t.undo} title={t.undo} disabled={locked || !undo.length} onClick={() => historyStep()}><Undo2 aria-hidden /></button>
        <button type="button" className="press fg-icon fg-wide" aria-label={t.redo} title={t.redo} disabled={locked || !redo.length} onClick={() => historyStep(true)}><Redo2 aria-hidden /></button>
        <div className="fg-menu">
          <button type="button" className="press fg-icon" aria-label={t.more} aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal aria-hidden /></button>
          {menu ? <>
            <button type="button" className="fg-shade" aria-label={t.close} tabIndex={-1} onClick={() => setMenu(false)} />
            <div className="fg-pop">
              <button type="button" disabled={!page} onClick={downloadPage}><Download aria-hidden />{t.saveHtml}</button>
              <button type="button" onClick={downloadZip}><Download aria-hidden />{t.saveZip}</button>
              <button type="button" disabled={locked} onClick={() => importRef.current?.click()}><Upload aria-hidden />{t.import}</button>
              <a href={`/projects${lang === "ru" ? "" : `?lang=${lang}`}`}><Shapes aria-hidden />{t.artifacts}</a>
              <p>{t.kept}</p>
            </div>
          </> : null}
        </div>
        {dock ? null : <button type="button" className="press fg-icon" aria-label={t.close} onClick={closeStudio}><X aria-hidden /></button>}
      </header>

      {panel ? <>
        <button type="button" className="fg-shade" aria-label={t.close} tabIndex={-1} onClick={() => setPanel(false)} />
        <section className="fg-shelf" aria-label={t.projects}>
          <header><h2>{t.projects}</h2><button type="button" className="press fg-icon" aria-label={t.close} onClick={() => setPanel(false)}><X aria-hidden /></button></header>
          <div className="fg-name">
            <input className="field" aria-label={t.projectName} disabled={locked} value={book.name} maxLength={50} onChange={(event) => book.setName(event.target.value)} />
            <button type="button" className="press fg-button" disabled={locked} onClick={() => void book.flush(true, book.status === "conflict").then((ok) => { if (ok) void book.list(); })}>{book.status === "conflict" ? t.saveCopy : t.save}</button>
          </div>
          <h3>{t.fresh}</h3>
          <div className="fg-presets">{Object.keys(FORGE_STARTERS).map((key) => <button key={key} type="button" className="press fg-button" disabled={locked} onClick={() => void book.switchTo(key).then(() => setView(forgePage(FORGE_STARTERS[key]!) ? "preview" : "code"))}>{key}</button>)}</div>
          <h3>{t.recent}</h3>
          {book.listError ? <button type="button" className="press fg-button" onClick={() => void book.list()}>{t.retry}</button> : null}
          {book.entries.map((entry) => (
            <button key={entry.id} type="button" className="press fg-entry" disabled={locked} aria-current={entry.id === book.id || undefined} onClick={() => void book.switchTo(null, entry.id).then(() => setView("talk"))}>
              <span>{entry.name.replace(/\.forge\.json$/, "")}</span><small>{new Date(entry.date).toLocaleDateString(lang)}</small>
            </button>
          ))}
          {book.more ? <button type="button" className="press fg-button" onClick={() => void book.list(book.entries.length)}>{t.showMore}</button> : null}
          <p className="fg-note">{t.info}</p>
        </section>
      </> : null}

      <nav className="fg-tabs" aria-label={t.sections}>
        {tab("talk", t.talk)}
        {tab("preview", t.preview, pageErrors.length ? <i aria-label={t.pageError} /> : null)}
        {tab("code", t.code)}
        {proposal ? tab("diff", t.changes, <b>{proposal.files.length}</b>) : null}
      </nav>

      <div className="fg-work" inert={panel}>
        <section className="fg-talk" aria-label={t.talk}>
          <div className="fg-log">
            {!book.history.length && !live && !proposal ? (
              <div className="fg-empty">
                <h2>{t.start}</h2>
                <p>{t.startHint}</p>
                <div>{FORGE_IDEAS[lang].map((idea) => <button key={idea.name} type="button" className="press fg-idea" disabled={locked} onClick={() => setTask(idea.task)}><strong>{idea.name}</strong><span>{idea.task}</span></button>)}</div>
              </div>
            ) : null}
            {book.history.map((turn, index) => (
              <div key={`${index}:${turn.task.slice(0, 20)}`} className="fg-turn"><p className="fg-said">{turn.task}</p><p className="fg-answer">{turn.summary}</p></div>
            ))}
            {live ? (
              <div className="fg-turn" role="status">
                <p className="fg-said">{live.task}</p>
                <div className="fg-live"><Spinner /><div><strong>{live.writing.length ? t.writing : t.thinking}{live.steps > 1 ? ` ${live.step}/${live.steps}` : ""}</strong><span>{t.away}</span>{live.writing.map((path) => <code key={path}>{path}</code>)}</div></div>
              </div>
            ) : null}
            {proposal ? (
              <div className="fg-card">
                <strong>{t.ready}</strong>
                <ul>{proposal.files.map((file) => <li key={file.path}><FileCode2 aria-hidden />{file.path}</li>)}</ul>
                <div>
                  <button type="button" className="press fg-button fg-main" onClick={() => apply()}>{t.apply}</button>
                  <button type="button" className="press fg-button" onClick={() => setView("diff")}>{t.look}</button>
                  <button type="button" className="press fg-button" onClick={() => discard()}>{t.reject}</button>
                </div>
              </div>
            ) : null}
            {error ? <p className="fg-error" role="alert">{error}</p> : null}
            {diskProblem ? <p className="fg-error" role="alert">{t.disk[book.status as "error" | "full" | "conflict"]} <button type="button" onClick={() => { setPanel(true); void book.list(); }}>{t.projects}</button></p> : null}
            <div ref={talkEnd} />
          </div>
        </section>

        <section className="fg-stage">
          <div className="fg-preview" hidden={stage !== "preview"}>
            <div className="fg-bar">
              {pages.length > 1
                ? <select aria-label={t.page} value={pagePath} onChange={(event) => setSelectedPage(event.target.value)}>{pages.map((file) => <option key={file.path}>{file.path}</option>)}</select>
                : <code>{pagePath}</code>}
              <div className="fg-sizes" role="group" aria-label={t.width}>
                {(Object.keys(WIDTHS) as (keyof typeof WIDTHS)[]).map((size) => <button key={size} type="button" className="press" title={t.sizes[size]} aria-label={t.sizes[size]} aria-pressed={viewport === size} onClick={() => setViewport(size)}>{WIDTHS[size]}</button>)}
              </div>
              <button type="button" className="press fg-icon" aria-label={t.reload} title={t.reload} onClick={() => setRevision((n) => n + 1)}><RotateCcw aria-hidden /></button>
              <button type="button" className="press fg-icon" aria-label={expanded ? t.collapse : t.expand} title={expanded ? t.collapse : t.expand} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}</button>
            </div>
            {pageErrors.length ? (
              <div className="fg-fault" role="status">
                <p><strong>{t.pageError}</strong> {pageErrors[0]}</p>
                {model ? <button type="button" className="press fg-button" disabled={locked} onClick={() => void ask(`${t.fixTask}\n${pageErrors.join("\n")}`.slice(0, 1_900), way === "review" ? "review" : "now")}>{t.fix}</button> : null}
              </div>
            ) : null}
            <div className="fg-frame" ref={setFrame}>
              {page ? (
                <div style={{ width: frameWidth * scale, height: "100%" }}>
                  {/* An opaque origin: the page runs, but cannot reach the site, its cookies or the network. */}
                  <iframe ref={frameRef} key={revision} title={t.preview} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={preview}
                    style={{ width: frameWidth, height: Math.max(120, frameSize.height / scale), transform: `scale(${scale})` }} />
                </div>
              ) : <p>{t.noPage}</p>}
            </div>
          </div>

          <div className="fg-code" hidden={stage !== "code"}>
            <div className="fg-files" role="group" aria-label={t.files}>
              {files.map((file) => <button key={file.path} type="button" className="press" aria-pressed={current.path === file.path} title={file.path} onClick={() => openFile(file.path)}>{file.path}</button>)}
              <button type="button" className="press fg-add" aria-label={t.add} title={t.add} disabled={locked || files.length >= MAX_FORGE_FILES} onClick={() => { setNaming("add"); setFileName(""); }}><Plus aria-hidden /></button>
            </div>
            {naming ? (
              <form className="fg-naming" onSubmit={nameFile}>
                <input className="field" autoFocus aria-label={naming === "rename" ? t.rename : t.add} placeholder={t.fileHint} maxLength={100} value={fileName} onChange={(event) => setFileName(event.target.value)} />
                <button type="submit" className="press fg-button fg-main" disabled={!fileName.trim()}>{naming === "rename" ? t.rename : t.addDo}</button>
                <button type="button" className="press fg-icon" aria-label={t.close} onClick={() => setNaming(null)}><X aria-hidden /></button>
              </form>
            ) : null}
            {searching ? (
              <div className="fg-search">
                <input ref={findInput} className="field" autoFocus aria-label={t.find} placeholder={t.find} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") findNext(); }} />
                <button type="button" className="press fg-button" aria-label={t.next} disabled={!matches} onClick={findNext}>{matches}<ChevronDown aria-hidden /></button>
                <input className="field" aria-label={t.replace} placeholder={t.replace} value={replacement} maxLength={8_000} onChange={(event) => setReplacement(event.target.value)} />
                <button type="button" className="press fg-button" disabled={locked || !matches} onClick={replaceAll}>{t.replaceAll}</button>
              </div>
            ) : null}
            <div className="fg-source">
              <pre aria-hidden>{numbers}</pre>
              <div data-coloured={Boolean(syntax) && coloured === current || undefined} key={current.path}>
                <pre aria-hidden className="fg-colour" dangerouslySetInnerHTML={{ __html: `${syntax}\n` }} />
                <textarea ref={editor} aria-label={current.path} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" maxLength={MAX_FORGE_FILE} readOnly={locked} value={current.content}
                  onScroll={(event) => {
                    const area = event.currentTarget;
                    const colour = area.previousElementSibling;
                    const gutter = area.parentElement?.previousElementSibling;
                    if (colour) { colour.scrollTop = area.scrollTop; colour.scrollLeft = area.scrollLeft; }
                    if (gutter) gutter.scrollTop = area.scrollTop;
                  }}
                  onChange={(event) => write(files.map((file) => file.path === current.path ? { ...file, content: event.target.value } : file), true)} />
              </div>
            </div>
            <div className="fg-foot">
              <button type="button" className="press fg-icon" aria-label={t.find} title={t.find} aria-pressed={searching} disabled={importing || book.loading} onClick={() => setSearching(!searching)}><Search aria-hidden /></button>
              <button type="button" className="press fg-icon" aria-label={t.rename} title={t.rename} disabled={locked} onClick={() => { setNaming("rename"); setFileName(current.path); }}><Pencil aria-hidden /></button>
              <button type="button" className="press fg-icon" aria-label={t.remove} title={t.remove} disabled={locked || files.length < 2} onClick={() => write(files.filter((file) => file.path !== current.path))}><Trash2 aria-hidden /></button>
              <span title={t.size}>{Math.round((total / MAX_FORGE_PROJECT) * 100)}%<meter aria-label={t.size} value={total} min={0} max={MAX_FORGE_PROJECT} high={MAX_FORGE_PROJECT * .9} optimum={0} /></span>
            </div>
          </div>

          {stage === "diff" ? (
            <div className="fg-diff">
              <header><h2>{t.changes}</h2>{proposal ? <div><button type="button" className="press fg-button" onClick={() => discard()}>{t.reject}</button><button type="button" className="press fg-button fg-main" onClick={() => apply()}>{t.apply}</button></div> : null}</header>
              <p>{proposal?.summary}</p>
              {proposal?.files.map((file) => {
                const previous = files.find((old) => old.path.toLowerCase() === file.path.toLowerCase());
                const diff = forgeDiff(previous?.content ?? "", file.content);
                return (
                  <details key={file.path} open>
                    <summary>{file.path} <span>−{diff.removed.length} +{diff.added.length}</span></summary>
                    <pre>{diff.removed.map((line, i) => <span className="fg-del" key={`d${i}`}><i>{diff.start + i}</i>− {line}{"\n"}</span>)}{diff.added.map((line, i) => <span className="fg-plus" key={`a${i}`}><i>{diff.start + i}</i>+ {line}{"\n"}</span>)}</pre>
                    {proposal.files.length > 1 ? <footer><button type="button" className="press fg-button" aria-label={`${t.reject}: ${file.path}`} onClick={() => discard(file.path, "diff")}>{t.reject}</button><button type="button" className="press fg-button" aria-label={`${t.apply}: ${file.path}`} onClick={() => apply(file.path)}>{t.apply}</button></footer> : null}
                  </details>
                );
              })}
            </div>
          ) : null}
        </section>

        <section className="fg-ask">
          {modelList.state !== "loading" && !models.length ? (
            <div className="fg-off"><p><strong>{modelList.state === "ready" ? t.noModels : t.modelsFailed}</strong> {t.byHand}</p><button type="button" className="press fg-icon" aria-label={t.retry} onClick={refresh}><RotateCcw aria-hidden /></button></div>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); void ask(task); }}>
              <textarea aria-label={t.task} placeholder={book.history.length ? t.task : t.firstTask} rows={1} maxLength={2_000} value={task} onChange={(event) => setTask(event.target.value)} disabled={busy}
                onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void ask(task); } }} />
              <div>
                <select aria-label={t.model} disabled={locked || !models.length} value={model} onChange={(event) => setModelChoice(event.target.value)}>
                  {models.length ? models.map((item) => <option key={item.name} value={item.name}>{item.displayName || item.name}</option>) : <option value="">{t.checking}</option>}
                </select>
                <select aria-label={t.way} title={t.ways[way].hint} disabled={locked} value={way} onChange={(event) => { const next = WAYS.find((item) => item === event.target.value) ?? "now"; setWay(next); try { localStorage.setItem(WAY_KEY, next); } catch { /* for this visit */ } }}>
                  {WAYS.map((item) => <option key={item} value={item}>{t.ways[item].name}</option>)}
                </select>
                {busy
                  ? <button type="button" className="press fg-send" aria-label={t.stop} disabled={!run} onClick={stopRun}><Square aria-hidden /></button>
                  : <button type="submit" className="press fg-send" aria-label={t.send} disabled={locked || !task.trim() || !model}><ArrowUp aria-hidden /></button>}
              </div>
            </form>
          )}
        </section>
      </div>
      {dock ? <div className="wd-page fg-dock">{dock}</div> : null}
    </main>
  );
}
