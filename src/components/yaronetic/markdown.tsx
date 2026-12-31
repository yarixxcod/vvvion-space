import {ChatLink} from "./chat-link";
import {markdownChunks,stabilizeMarkdown} from "@/lib/ai/stream-markdown";
import type { Source } from "@/lib/ai/types";
import { httpUrl, sourceKey } from "@/lib/ai/search-rank";
import { createContext, useContext, memo, useEffect, useMemo, useState, lazy, Suspense, type ReactNode } from "react";
import { createPortal } from "react-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, Eye, X } from "lucide-react";
import { copyText } from "@/lib/copy-text";
import { BackButton } from "@/components/yaronetic/back-button";
import { QuestionCard } from "@/components/yaronetic/question-card";
import { evaluate, formatCalc } from "@/lib/ai/calc";
import { prepareMath, type MathSlot } from "@/lib/ai/math";
import { parseQuestionBlock, splitQuestionText } from "@/lib/ai/question";
import { splitRich, type StepCard } from "@/lib/ai/steps";
import { fenceAscii, isAsciiLang, looksLikeAscii } from "@/lib/ascii";
import { pushBackLayer } from "@/lib/app-back";
import { splitChatCards, type ChatCardPart } from "@/lib/ai/chat-card-fences";

import { artifactKind } from "@/lib/artifacts";
import { ArtifactCard } from "./artifact-card";
import { useArtifactOpener } from "./artifact-context";

const InlineChatCard = lazy(() => import("./inline-chat-card"));

const EMPTY_SOURCES: Source[] = [];
const CitationSources = createContext<Source[]>(EMPTY_SOURCES);

type HL = {
  registerLanguage: (name: string, def: unknown) => void;
  getLanguage: (name: string) => unknown;
  highlight: (code: string, opts: { language: string }) => { value: string };
  highlightAuto: (code: string, langs: string[]) => { value: string };
};

let highlighter: Promise<HL> | null = null;

function loadHighlighter() {
  if (!highlighter) {
    highlighter = (async () => {
      const core = await import("highlight.js/lib/core");
      const hljs = core.default as HL;
      const mods = await Promise.all([
        import("highlight.js/lib/languages/bash"),
        import("highlight.js/lib/languages/css"),
        import("highlight.js/lib/languages/go"),
        import("highlight.js/lib/languages/javascript"),
        import("highlight.js/lib/languages/json"),
        import("highlight.js/lib/languages/markdown"),
        import("highlight.js/lib/languages/python"),
        import("highlight.js/lib/languages/rust"),
        import("highlight.js/lib/languages/sql"),
        import("highlight.js/lib/languages/typescript"),
        import("highlight.js/lib/languages/xml"),
        import("highlight.js/lib/languages/java"),
        import("highlight.js/lib/languages/c"),
        import("highlight.js/lib/languages/cpp"),
        import("highlight.js/lib/languages/yaml"),
        import("highlight.js/lib/languages/php"),
      ]);
      const pick = (mod: { default: unknown }) => mod.default;
      const [bash, css, go, javascript, json, markdownLang, python, rust, sql, typescript, xml, java, c, cpp, yaml, php] = mods;
      hljs.registerLanguage("javascript", pick(javascript));
      hljs.registerLanguage("js", pick(javascript));
      hljs.registerLanguage("jsx", pick(javascript));
      hljs.registerLanguage("typescript", pick(typescript));
      hljs.registerLanguage("ts", pick(typescript));
      hljs.registerLanguage("tsx", pick(typescript));
      hljs.registerLanguage("python", pick(python));
      hljs.registerLanguage("py", pick(python));
      hljs.registerLanguage("bash", pick(bash));
      hljs.registerLanguage("sh", pick(bash));
      hljs.registerLanguage("shell", pick(bash));
      hljs.registerLanguage("json", pick(json));
      hljs.registerLanguage("css", pick(css));
      hljs.registerLanguage("html", pick(xml));
      hljs.registerLanguage("xml", pick(xml));
      hljs.registerLanguage("sql", pick(sql));
      hljs.registerLanguage("go", pick(go));
      hljs.registerLanguage("rust", pick(rust));
      hljs.registerLanguage("markdown", pick(markdownLang));
      hljs.registerLanguage("md", pick(markdownLang));
      hljs.registerLanguage("java", pick(java));
      hljs.registerLanguage("c", pick(c));
      hljs.registerLanguage("cpp", pick(cpp));
      hljs.registerLanguage("hpp", pick(cpp));
      hljs.registerLanguage("yaml", pick(yaml));
      hljs.registerLanguage("yml", pick(yaml));
      hljs.registerLanguage("php", pick(php));
      return hljs;
    })();
  }
  return highlighter;
}

function sanitizeHighlight(value: string) {
  return value.replace(/<[^>]*>/g, (tag) => (/^<\/?span(?:\s+class="[a-zA-Z0-9_\- ]*")?\s*>$/.test(tag) ? tag : escapeHtml(tag)));
}

async function highlight(code: string, lang?: string) {
  if (code.length > 40_000) return escapeHtml(code);
  if(!lang || ["plain","text","txt","plaintext"].includes(lang.toLowerCase()))return escapeHtml(code);
  const hljs = await loadHighlighter();
  if (hljs.getLanguage(lang)) return sanitizeHighlight(hljs.highlight(code, { language: lang }).value);
  return escapeHtml(code);
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "\u0026amp;").replaceAll("<", "\u0026lt;").replaceAll(">", "\u0026gt;").replaceAll('"', "\u0026quot;");
}

function nodeText(value: ReactNode): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(nodeText).join("");
  if (value && typeof value === "object" && "props" in value) {
    const props = (value as { props?: { children?: ReactNode } }).props;
    return nodeText(props?.children);
  }
  return "";
}

function languageLabel(lang?: string) {
  const key = (lang || "").toLowerCase();
  const names: Record<string, string> = {
    plain:"текст",text:"текст",txt:"текст",plaintext:"текст",
    ts: "TypeScript",
    tsx: "TSX",
    typescript: "TypeScript",
    js: "JavaScript",
    jsx: "JSX",
    javascript: "JavaScript",
    py: "Python",
    python: "Python",
    bash: "Bash",
    sh: "Shell",
    shell: "Shell",
    json: "JSON",
    css: "CSS",
    html: "HTML",
    xml: "XML",
    sql: "SQL",
    go: "Go",
    rust: "Rust",
    java: "Java",
    c: "C",
    cpp: "C++",
    hpp: "C++",
    yaml: "YAML",
    yml: "YAML",
    php: "PHP",
    md: "Markdown",
    markdown: "Markdown",
  };
  return names[key] || (key ? key : "текст");
}

export { copyText } from "@/lib/copy-text";

function previewDoc(code: string) {
  if (/<html[\s>]/i.test(code) || /<!doctype/i.test(code)) return code;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${code}</body></html>`;
}

function isHtmlBlock(lang: string | undefined, code: string) {
  const key = (lang || "").toLowerCase();
  if (key === "html" || key === "htm" || key === "svg") return true;
  return !key && /^\s*(<!doctype html|<html|<svg)/i.test(code);
}

function AsciiBlock({ code }: { code: string }) {
  return <pre className="ascii-art">{code.replace(/\n$/, "")}</pre>;
}

/** In a chat with a panel, pages, drawings and documents become a card; long code keeps its text and gains a button. */
function CodeBlock(props: { code: string; lang?: string; live?: boolean }) {
  const open = useArtifactOpener();
  const kind = open ? artifactKind(props.lang ?? "", props.code) : null;
  if (!open || !kind) return <PlainCodeBlock {...props} />;
  if (kind === "code") return <PlainCodeBlock {...props} onOpen={props.live ? undefined : () => open(props.code)} />;
  return <ArtifactCard kind={kind} code={props.code} live={props.live} onOpen={() => open(props.code)} />;
}

function PlainCodeBlock({ code, lang, live, onOpen }: { code: string; lang?: string; live?: boolean; onOpen?: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [wrap, setWrap] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);
  const [full, setFull] = useState(false);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const preview = isHtmlBlock(lang, code);
  useEffect(() => {
    if (!live) return;
    setPreviewCode(null);
    setFull(false);
  }, [live]);
  useEffect(() => {
    if (live) {
      setHtml(null);
      return;
    }
    let alive = true;
    void highlight(code, lang).then((value) => {
      if (alive) setHtml(value);
    });
    return () => {
      alive = false;
    };
  }, [code, lang, live]);
  useEffect(() => {
    if (!full) return;
    return pushBackLayer(() => setFull(false));
  }, [full]);
  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setFull(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [full]);
  const showPreview = Boolean(preview && previewCode && !live);
  const lines = code.replace(/\n$/, "").split("\n");
  const label = languageLabel(lang);
  const doc = useMemo(() => (showPreview || full ? previewDoc(previewCode || code) : ""), [showPreview, full, previewCode, code]);
  return (
    <div className="code-frame">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-1.5 text-xs text-faint">
        <span className="font-mono tracking-wide">{label}</span>
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {onOpen ? <button type="button" className="press inline-flex h-10 items-center rounded-lg px-2 text-muted hover:bg-subtle hover:text-fg" onClick={onOpen}>Открыть</button> : null}
          {preview ? (
            <button
              type="button"
              className="press inline-flex h-10 items-center gap-1 rounded-lg px-2 text-muted hover:bg-subtle hover:text-fg disabled:opacity-40"
              disabled={Boolean(live)}
              onClick={() => setPreviewCode((current) => (current ? null : code))}
            >
              <Eye className="size-3.5" />
              {showPreview ? "Код" : "Просмотр"}
            </button>
          ) : null}
          <button type="button" className="press inline-flex h-10 items-center rounded-lg px-2 text-muted hover:bg-subtle hover:text-fg" onClick={() => setWrap((value) => !value)}>
            {wrap ? "В строку" : "Перенос"}
          </button>
          <button
            type="button"
            className="press inline-flex h-10 items-center gap-1 rounded-lg px-2 text-muted hover:bg-subtle hover:text-fg"
            onClick={() => {
              void copyText(code).then((ok) => {
                if (!ok) return;
                setDone(true);
                window.setTimeout(() => setDone(false), 1200);
              });
            }}
          >
            {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {done ? "Скопировано" : "Копировать"}
          </button>
        </span>
      </div>
      {showPreview ? (
        <div className="bg-white">
          <iframe title="Просмотр HTML" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc} className="html-preview h-[28rem] w-full bg-white" />
          <div className="flex justify-end border-t border-line bg-elev px-2 py-1.5">
            <button type="button" className="press h-10 rounded-lg px-2 text-xs text-muted" onClick={() => setFull(true)}>
              На весь экран
            </button>
          </div>
        </div>
      ) : (
        <div className={wrap ? "overflow-x-hidden" : "scroll-x"}>
          <div className="flex min-w-full">
            {wrap ? null : (
              <div className="code-gutter select-none" aria-hidden="true">
                {lines.map((_, index) => (
                  <span key={index}>{index + 1}</span>
                ))}
              </div>
            )}
            <pre className={wrap ? "code-lines code-wrap" : "code-lines"}>
              <code>{html == null ? code : <span dangerouslySetInnerHTML={{ __html: html }} />}</code>
            </pre>
          </div>
        </div>
      )}
      {full && previewCode && typeof document !== "undefined"
        ? createPortal(
            <div className="fixed inset-0 z-[80] flex flex-col bg-black/80 p-3" role="dialog" aria-modal="true" aria-label="Просмотр HTML">
              <div className="mb-2 flex items-center justify-between">
                <BackButton onClick={() => setFull(false)} label="Назад" className="text-white" />
                <button type="button" className="press hidden h-11 items-center gap-1.5 rounded-2xl bg-elev px-3 text-sm md:inline-flex" onClick={() => setFull(false)}>
                  <X className="size-4" />
                  Закрыть
                </button>
              </div>
              <iframe title="Просмотр HTML на весь экран" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={previewDoc(previewCode)} className="html-preview min-h-0 w-full flex-1 rounded-2xl bg-white" />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function markdownComponents(live: boolean | undefined, slots: MathSlot[], sources: Source[] = []): Components {
  return {
    pre({node,children}) {
      const code=node?.children.find(child=>child.type==="element"&&child.tagName==="code");
      const classes=code?.type==="element"?code.properties.className:undefined;
      const className=Array.isArray(classes)?classes.join(" "):String(classes||"");
      const lang=/language-([\w#+.-]+)/.exec(className)?.[1];
      const raw=nodeText(children).replace(/\n$/,"");
      if(lang==="calc")return <CalcBlock code={raw}/>;
      if(isAsciiLang(lang)||(!lang&&looksLikeAscii(raw)))return <AsciiBlock code={raw}/>;
      return <CodeBlock code={raw} lang={lang||(isHtmlBlock(lang,raw)?"html":undefined)} live={live}/>;
    },
    span({ className, children }) {
      const name = Array.isArray(className) ? className.join(" ") : className || "";
      const index = /math-i-(\d+)/.exec(name);
      if (index) {
        const slot = slots[Number(index[1])];
        if (slot) return <MathView tex={slot.tex} display={slot.display} raw={slot.raw} />;
      }
      return <span className={name}>{children}</span>;
    },
    code({children}) {return <code>{children}</code>;},
    a({ href, children }) {
      const target = httpUrl(href) || (href?.startsWith("/") && !href.startsWith("//") ? href : "");
      if(!target)return <span>{children}</span>;
      const index = target ? sources.findIndex(source => sourceKey(source.url) === sourceKey(target)) : -1;
      const numeric = /^\d+$/.test(String(children).trim());
      if (index >= 0 && numeric) return <ChatLink className="search-citation" href={target} target="_blank" rel="noreferrer noopener nofollow" title={sources[index].title} aria-label={`Источник ${index + 1}: ${sources[index].title}`}>{index + 1}</ChatLink>;
      return (
        <ChatLink href={target}>
          {children}
        </ChatLink>
      );
    },
    table({ children }) {
      return (
        <div className="scroll-x my-3 rounded-xl border border-line">
          <table className="!my-0 w-max min-w-full border-collapse text-left text-sm">{children}</table>
        </div>
      );
    },
  };
}

function remarkMathTokens() {
  return (tree: unknown) => {
    walkMath(tree);
  };
}

type MdNode = { type?: string; value?: string; children?: MdNode[]; data?: { hName: string; hProperties: { className: string } } };

function walkMath(node: unknown) {
  if (!node || typeof node !== "object" || !("children" in node)) return;
  const children = (node as { children?: MdNode[] }).children;
  if (!children) return;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (!child) continue;
    // Models break lines inside table cells with a tag; everything else of HTML stays text.
    if (child.type === "html" && /^<br\s*\/?>$/i.test(child.value ?? "")) { children[i] = { type: "break" }; continue; }
    if (child.type === "text" && typeof child.value === "string" && child.value.includes("@@MATH")) {
      const pieces: MdNode[] = [];
      let last = 0;
      for (const match of child.value.matchAll(/@@MATH(\d+)@@/g)) {
        const at = match.index ?? 0;
        if (at > last) pieces.push({ type: "text", value: child.value.slice(last, at) });
        pieces.push({ type: "mathToken", data: { hName: "span", hProperties: { className: `math-slot math-i-${match[1]}` } } });
        last = at + match[0].length;
      }
      if (last < child.value.length) pieces.push({ type: "text", value: child.value.slice(last) });
      children.splice(i, 1, ...pieces);
      i += pieces.length - 1;
      continue;
    }
    walkMath(child);
  }
}

function MathView({ tex, display, raw }: { tex: string; display: boolean; raw: string }) {
  const [rendered, setRendered] = useState<{ tex: string; display: boolean; html: string }>();
  useEffect(() => {
    let live = true;
    void Promise.all([import("katex/dist/katex.min.css"), import("katex")]).then(([, mod]) => {
      if (!live) return;
      try {
        const html = mod.default.renderToString(tex, {
          displayMode: display, throwOnError: true, strict: "ignore",
          trust: false, maxExpand: 300, maxSize: 20, output: "htmlAndMathml",
        });
        setRendered({ tex, display, html });
      } catch {
        setRendered(undefined);
      }
    }).catch(() => { if (live) setRendered(undefined); });
    return () => { live = false; };
  }, [tex, display]);
  if (!rendered || rendered.tex !== tex || rendered.display !== display) {
    // Unsupported KaTeX syntax is readable source, not a red error paragraph.
    return <span data-math-fallback="" className={`max-w-full whitespace-pre-wrap [overflow-wrap:anywhere] text-current ${display ? "my-2 block" : ""}`}>{raw}</span>;
  }
  return <span
    className={display ? "math-display [direction:ltr] [&>.katex-display]:w-max [&>.katex-display]:min-w-full" : "math-inline"}
    data-no-swipe=""
    dangerouslySetInnerHTML={{ __html: rendered.html }}
  />;
}

function AskView({
  raw,
  closed,
  live,
  interactive,
  note,
  onSubmit,
}: {
  raw: string;
  closed: boolean;
  live?: boolean;
  interactive?: boolean;
  note?: string;
  onSubmit?: (text: string) => void;
}) {
  const block = useMemo(() => parseQuestionBlock(raw), [raw]);
  useEffect(() => {
    if (!block && !(live && !closed)) console.warn("[vvvion-question] invalid");
  }, [block, live, closed]);
  if (!block) {
    if (live && !closed) {
      return (
        <div className="my-3 rounded-2xl border border-line bg-elev px-3 py-3">
          <p className="text-sm text-muted">Готовлю вопрос…</p>
        </div>
      );
    }
    return <CodeBlock code={raw} lang="json" />;
  }
  return (
    <QuestionCard
      block={block}
      live={Boolean(live)}
      interactive={Boolean(interactive) && !live}
      answered={Boolean(note) && !live}
      note={note?.slice(0, 300)}
      onSubmit={onSubmit}
    />
  );
}

export function Markdown({
  sources = EMPTY_SOURCES,
  text,
  live = false,
  askable = false,
  allowCards = false,
  askNote,
  onAsk,
}: {
  text: string;
  sources?: Source[];
  live?: boolean;
  askable?: boolean;
  allowCards?: boolean;
  askNote?: string;
  onAsk?: (text: string) => void;
}) {
  const parts = useMemo(() => {
    const chunks = allowCards ? splitChatCards(text) : [{ kind: "markdown" as const, text }];
    return chunks.flatMap<Extract<ChatCardPart, { kind: "card" }> | ReturnType<typeof splitQuestionText>[number]>(part =>
      part.kind === "card" ? [part] : splitQuestionText(part.text));
  }, [text, allowCards]);
  let askSeen = false;
  return (
    <CitationSources.Provider value={sources}><div className="prose-y">
      {parts.map((part, index) => {
        if (part.kind === "card") {
          return (
            <Suspense key={`card-${index}`} fallback={<div aria-hidden="true" className="my-3 h-10 rounded-xl border border-line bg-elev" />}>
              <InlineChatCard html={part.html} closed={part.closed} overflow={part.overflow} live={live} />
            </Suspense>
          );
        }
        if (part.kind === "ask") {
          const first = !askSeen;
          askSeen = true;
          return (
            <AskView
              key={`q-${index}`}
              raw={part.raw}
              closed={part.closed}
              live={live}
              interactive={askable && first}
              note={askNote}
              onSubmit={onAsk}
            />
          );
        }
        return splitRich(part.text).map((piece, inner) =>
          piece.kind === "steps" ? (
            <StepList key={`${index}-s-${inner}`} steps={piece.steps} live={live} />
          ) : (
            <SettledMarkdown key={`${index}-m-${inner}`} text={piece.text} live={live} />
          ),
        );
      })}
    </div></CitationSources.Provider>
  );
}

function SettledMarkdown({text,live}:{text:string;live?:boolean}){
  const chunks=markdownChunks(text);
  return <>{chunks.map((chunk,index)=>{const tail=Boolean(live)&&index===chunks.length-1;return <MarkdownBody key={index} text={tail?stabilizeMarkdown(chunk):chunk} live={tail}/>;})}</>;
}

const MarkdownBody = memo(function MarkdownBody({ text, live }: { text: string; live?: boolean }) {
  const prepared = useMemo(() => {
    const math = prepareMath(text);
    return { text: fenceAscii(math.text), slots: math.slots };
  }, [text]);
  const sources = useContext(CitationSources);
  const components = useMemo(() => markdownComponents(live, prepared.slots, sources), [live, prepared.slots, sources]);
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkMathTokens]} components={components}>
      {prepared.text}
    </ReactMarkdown>
  );
});

function StepList({ steps, live }: { steps: StepCard[]; live?: boolean }) {
  return (
    <ol className="step-list">
      {steps.map((step, index) => (
        <li key={index} className="step-card">
          <div className="step-head">
            <span className="step-index">{index + 1}</span>
            <span className="min-w-0">
              <span className="step-title">{step.title || `Шаг ${index + 1}`}</span>
              {step.subtitle ? <span className="step-sub">{step.subtitle}</span> : null}
            </span>
          </div>
          {step.body ? <MarkdownBody text={step.body} live={live && index === steps.length - 1} /> : null}
        </li>
      ))}
    </ol>
  );
}

function CalcBlock({ code }: { code: string }) {
  const lines = code.split("\n").map((line) => line.trim()).filter(Boolean);
  return (
    <div className="calc-card">
      {lines.map((line) => {
        const value = evaluate(line);
        return (
          <p key={line} className="calc-line">
            <span>{line}</span>
            <span className="calc-value">{value == null ? "не посчиталось" : formatCalc(value)}</span>
          </p>
        );
      })}
    </div>
  );
}
