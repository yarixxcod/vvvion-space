import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronLeft, Code2, Coins, FileText, Globe, KeyRound, Plug, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { pushBackLayer } from "@/lib/app-back";
import { MCP_GALLERY, galleryCard, type McpCard, type McpCardState } from "@/lib/ai/mcp-gallery";
import { MCP_MAX, MCP_SETTINGS_CHANGED, loadMcp, type AccountMcpChange, type AccountMcpLink } from "@/lib/ai/mcp";
import { getMcpGallery, getMcpSettings, updateMcpSettings } from "@/lib/ai/mcp-probe";
import { ui } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { Spinner } from "./spinner";
import "./mcp-gallery.css";

const KIND = { web: Globe, code: Code2, docs: FileText, money: Coins } as const;

function CardMark({ kind }: { kind?: McpCard["kind"] }) {
  const Icon = kind ? KIND[kind] : Plug;
  return <span className="mg-mark" data-kind={kind} aria-hidden="true"><Icon /></span>;
}

export function McpDialog({ open, ownerId, onClose, onBack }: { open: boolean; ownerId?: string; onClose: () => void; onBack: () => void }) {
  const lang = useLang();
  const tx = useTx();
  const dialogRef = useRef<HTMLElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [rows, setRows] = useState<AccountMcpLink[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [editingToken, setEditingToken] = useState<string | null>(null);
  const [replacement, setReplacement] = useState("");
  const [busy, setBusy] = useState(true);
  const [adding, setAdding] = useState("");
  const [states, setStates] = useState<Record<string, McpCardState>>({});
  const [error, setError] = useState("");
  const [legacy, setLegacy] = useState<ReturnType<typeof loadMcp>>([]);

  useEffect(() => setNode(document.body), []);
  useEffect(() => {
    if (!open || !ownerId) return;
    let live = true;
    setLegacy(loadMcp());
    void getMcpSettings().then((result) => {
      if (live) setRows(result);
    }).catch(() => {
      if (live) setError("MCP_LOAD_FAILED");
    }).finally(() => {
      if (live) setBusy(false);
    });
    return () => { live = false; };
  }, [open, ownerId]);
  useEffect(() => {
    if (!open || !ownerId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    let tries = 0;
    const load = () => void getMcpGallery().then((list) => {
      if (!live) return;
      setStates(Object.fromEntries(list.map((row) => [row.id, row])));
      if (list.some((row) => row.state === "checking") && ++tries < 5) timer = setTimeout(load, 4_000);
    }, () => undefined);
    load();
    return () => { live = false; clearTimeout(timer); };
  }, [open, ownerId]);
  useEffect(() => {
    if (!open) return;
    return pushBackLayer(onBack);
  }, [open, onBack]);
  useEffect(() => {
    if (!open || !node) return;
    const returnFocus = document.activeElement;
    firstRef.current?.focus();
    return () => { if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus(); };
  }, [open, node]);
  useEffect(() => {
    if (!open || !node) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onBack();
      } else if (event.key === "Tab") {
        const pane = dialogRef.current;
        if (!pane) return;
        const tabOrder = Array.from(pane.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), summary"))
          .filter((element) => element.getClientRects().length !== 0);
        const first = tabOrder[0];
        const last = tabOrder[tabOrder.length - 1];
        if (!pane.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, node, onBack]);

  if (!open || !node) return null;

  function hostOf(value: string) {
    try { return new URL(value).hostname; } catch { return ""; }
  }

  async function change(input: AccountMcpChange) {
    if (!ownerId || busy) return;
    setBusy(true);
    setAdding(input.action === "add" ? input.endpoint : "");
    setError("");
    try {
      setRows(await updateMcpSettings({ data: input }));
      if (input.action === "add") {
        setName("");
        setUrl("");
      }
      if (input.action === "refresh") setEditingToken(null);
    } catch (failure) {
      const code = failure instanceof Error ? failure.message : "";
      setError(/^MCP_[A-Z_]+$/.test(code) ? code : "MCP_LOAD_FAILED");
      try { setRows(await getMcpSettings()); } catch { /* keep prior list visible */ }
    } finally {
      setToken("");
      setReplacement("");
      setAdding("");
      setBusy(false);
      window.dispatchEvent(new Event(MCP_SETTINGS_CHANGED));
    }
  }

  function preferences(row: AccountMcpLink, patch: Partial<Pick<AccountMcpLink, "mode" | "enabled" | "enabledTools">>) {
    void change({ action: "update", id: row.id, revision: row.revision, mode: row.mode, enabled: row.enabled, enabledTools: row.enabledTools, ...patch });
  }

  const messages: Record<string, { ru: string; en: string; kk: string }> = {
    MCP_INVALID_ENDPOINT: { ru: "Нужна публичная HTTPS-ссылка без параметров, логина и пароля.", en: "Use a public HTTPS endpoint without query parameters or credentials.", kk: "Параметрлері, логині және құпиясөзі жоқ ашық HTTPS сілтемесін пайдаланыңыз." },
    MCP_INVALID_TOKEN: { ru: "Неверный формат Bearer-токена.", en: "Invalid Bearer token format.", kk: "Bearer токенінің пішімі қате." },
    MCP_STORAGE_UNAVAILABLE: { ru: "Хранилище токенов недоступно. При необходимости переподключите сервер.", en: "Token storage is unavailable. Reconnect the server if needed.", kk: "Токен қоймасына қол жеткізу мүмкін емес. Қажет болса, серверді қайта қосыңыз." },
    MCP_ALREADY_ADDED: { ru: "Этот сервер уже подключён.", en: "This server is already connected.", kk: "Бұл сервер қосылған." },
    MCP_LIMIT: { ru: "Можно подключить до восьми серверов.", en: "You can connect up to eight servers.", kk: "Сегіз серверге дейін қосуға болады." },
    MCP_PROBE_FAILED: { ru: "Сервер не ответил как MCP. Проверьте адрес и токен. Вход через браузер (OAuth) пока не поддерживается.", en: "The server did not answer as MCP. Check the address and token. Browser sign-in (OAuth) is not supported yet.", kk: "Сервер MCP ретінде жауап бермеді. Мекенжай мен токенді тексеріңіз. Браузер арқылы кіру (OAuth) әзірге жоқ." },
    MCP_BUSY: { ru: "Подождите немного перед следующей проверкой.", en: "Wait a moment before checking again.", kk: "Қайта тексермес бұрын сәл күтіңіз." },
    MCP_CONFLICT: { ru: "Настройки изменились на другом устройстве. Повторите действие.", en: "Settings changed on another device. Try again.", kk: "Баптаулар басқа құрылғыда өзгерді. Әрекетті қайталаңыз." },
    MCP_LOAD_FAILED: { ru: "Не удалось загрузить настройки MCP.", en: "Could not load MCP settings.", kk: "MCP баптауларын жүктеу мүмкін болмады." },
  };
  const tokenLabel = tx({ ru: "Bearer-токен (необязательно)", en: "Bearer token (optional)", kk: "Bearer токені (міндетті емес)" });
  const refreshLabel = tx({ ru: "Обновить инструменты", en: "Refresh tools", kk: "Құралдарды жаңарту" });
  const activeIds = new Set(rows.map((row) => row.endpoint));
  const previous = legacy.filter((row) => !activeIds.has(row.url));

  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4" role="presentation" onClick={onBack}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="mcp-title"
        className="vv-sheet vv-sheet--layout flex max-h-[min(100dvh,46rem)] w-full max-w-2xl flex-col overflow-hidden" onClick={(event) => event.stopPropagation()}>
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-line px-3 py-3 sm:px-5">
          <button ref={firstRef} type="button" className="press inline-flex size-11 shrink-0 items-center justify-center rounded-2xl text-fg" aria-label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} onClick={onBack}>
            <ChevronLeft className="size-6" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 pt-1">
            <h2 id="mcp-title" className="text-base font-medium">MCP</h2>
            <p className="text-sm text-muted">{tx({
              ru: "Сервисы, к которым ИИ обращается во время ответа.",
              en: "Services the AI can use while answering.",
              kk: "ЖИ жауап бергенде қолданатын сервистер.",
            })}</p>
          </div>
          <button type="button" className="press inline-flex size-11 shrink-0 items-center justify-center rounded-2xl border border-line text-muted" aria-label={ui(lang, "close")} onClick={onClose}>
            <X className="size-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5" aria-busy={!!ownerId && busy}>
          {!ownerId ? <p className="text-sm text-muted">{tx({ ru: "Войдите, чтобы настроить MCP.", en: "Sign in to set up MCP.", kk: "MCP баптау үшін кіріңіз." })}</p> : <>
            {error ? <p className="mb-3 text-sm text-danger" role="alert">{tx(messages[error] ?? messages.MCP_LOAD_FAILED)}</p> : null}
            {rows.length ? <h3 className="mb-2 text-sm font-semibold">{tx({ ru: "Подключено", en: "Connected", kk: "Қосылған" })} <span className="font-normal text-muted">{rows.length}/{MCP_MAX}</span></h3> : null}
            <ul className="flex flex-col gap-3">
              {rows.map((row) => (
                <li key={row.id} className="min-w-0 space-y-2 rounded-2xl border border-line p-3">
                  <div className="flex items-center gap-1.5">
                    <CardMark kind={galleryCard(row.endpoint)?.kind} />
                    <div className="ml-1.5 min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{row.label}</p>
                      <p className="truncate text-xs text-muted" title={row.endpoint}>{hostOf(row.endpoint)}</p>
                    </div>
                    <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted" aria-label={refreshLabel} disabled={busy} onClick={() => void change({ action: "refresh", id: row.id, revision: row.revision })}><RefreshCw className="size-4" aria-hidden /></button>
                    <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted" aria-label={ui(lang, "delete")} disabled={busy} onClick={() => void change({ action: "remove", id: row.id, revision: row.revision })}><Trash2 className="size-4" aria-hidden /></button>
                  </div>
                  <p className={row.status === "ready" ? "text-xs text-muted" : "text-xs text-danger"}>
                    {row.status === "ready" ? tx({ ru: "Работает", en: "Working", kk: "Жұмыс істейді" }) : tx({ ru: "Ошибка проверки", en: "Check failed", kk: "Тексеру қатесі" })}
                    {" · "}{tx({ ru: "проверено", en: "checked", kk: "тексерілді" })} {new Date(row.checkedAt).toLocaleString(uiLocale(lang), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{row.authenticated ? " · Bearer" : ""}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" checked={row.enabled} disabled={busy} onChange={(event) => preferences(row, { enabled: event.target.checked })} />
                      {tx({ ru: "Подключён", en: "Enabled", kk: "Қосулы" })}
                    </label>
                    <label className="flex min-h-11 flex-wrap items-center gap-2">
                      {tx({ ru: "Вызовы:", en: "Calls:", kk: "Шақырулар:" })}
                      <select className="h-11 max-w-full rounded-xl border border-line bg-bg px-2" value={row.mode} disabled={busy} onChange={(event) => preferences(row, { mode: event.target.value === "always" ? "always" : "auto" })}>
                        <option value="auto">{tx({ ru: "Когда назову сервис", en: "When I name it", kk: "Атын атағанда" })}</option>
                        <option value="always">{tx({ ru: "ИИ решает сам", en: "The AI decides", kk: "ЖИ өзі шешеді" })}</option>
                      </select>
                    </label>
                  </div>
                  {row.tools.length ? <details>
                    <summary className="min-h-11 cursor-pointer py-2.5 text-sm">{tx({ ru: "Инструменты", en: "Tools", kk: "Құралдар" })} ({row.enabledTools.length}/{row.tools.length})</summary>
                    {row.tools.map((tool) => <label key={tool} className="flex min-h-11 items-center gap-2 text-xs">
                      <input type="checkbox" disabled={busy || !row.readOnlyTools.includes(tool) && !row.unmarkedTools.includes(tool)} checked={row.enabledTools.includes(tool)} onChange={(event) => preferences(row, { enabledTools: event.target.checked ? [...row.enabledTools, tool] : row.enabledTools.filter((item) => item !== tool) })} />
                      <span className="break-all">{tool}</span>
                      {row.unmarkedTools.includes(tool) ? <span className="text-muted">{tx({ ru: "Автор не указал, меняет ли данные", en: "The author didn’t say if it changes data", kk: "Деректі өзгерте ме, авторы көрсетпеген" })}</span> : !row.readOnlyTools.includes(tool) ? <span className="text-muted">{tx({ ru: "Меняет данные, недоступен", en: "Can change data", kk: "Деректі өзгертеді, қолжетімсіз" })}</span> : null}
                    </label>)}
                  </details> : null}
                  <button type="button" className="press inline-flex min-h-11 items-center gap-2 rounded-xl px-1 text-sm text-muted" onClick={() => { setReplacement(""); setEditingToken(editingToken === row.id ? null : row.id); }} disabled={busy}>
                    <KeyRound className="size-4" aria-hidden />{tx({ ru: "Настроить токен", en: "Configure token", kk: "Токенді баптау" })}
                  </button>
                  {editingToken === row.id ? <div className="flex flex-wrap items-center gap-2">
                    <input type="password" className="field w-full" autoComplete="off" maxLength={2048} value={replacement} onChange={(event) => setReplacement(event.target.value)} placeholder={tokenLabel} aria-label={tokenLabel} />
                    <button type="button" className="press min-h-11 rounded-xl border border-line px-3 text-sm" disabled={busy || !replacement.trim()} onClick={() => void change({ action: "refresh", id: row.id, revision: row.revision, token: replacement })}>{tx({ ru: "Проверить и заменить", en: "Verify and replace", kk: "Тексеру және ауыстыру" })}</button>
                    {row.authenticated ? <button type="button" className="press min-h-11 rounded-xl px-3 text-sm" disabled={busy} onClick={() => void change({ action: "refresh", id: row.id, revision: row.revision, removeToken: true })}>{tx({ ru: "Отключить токен", en: "Switch to no token", kk: "Токенсіз ауыстыру" })}</button> : null}
                  </div> : null}
                </li>
              ))}
            </ul>
            {previous.length ? <details className="my-3 rounded-2xl border border-line px-3 text-sm">
              <summary className="min-h-11 cursor-pointer py-2.5">{tx({ ru: "Старые ссылки на этом устройстве", en: "Previous links on this device", kk: "Осы құрылғыдағы бұрынғы сілтемелер" })}</summary>
              {previous.map((row) => <button type="button" key={row.id} className="press block min-h-11 max-w-full truncate text-start text-muted" disabled={busy} onClick={() => { setUrl(row.url); setName(row.name); setToken(""); }}>{row.name} · {hostOf(row.url)}</button>)}
            </details> : null}
            <h3 className="mt-5 mb-1 text-sm font-semibold first:mt-0">{tx({ ru: "Галерея", en: "Gallery", kk: "Галерея" })}</h3>
            <p className="mb-3 text-xs text-muted">{tx({ ru: "Открытые серверы без регистрации. Состояние проверяет сервер VVVion. Подключённому сервису уходит текст задачи.", en: "Open servers, no sign-up. VVVion’s server checks their state. A connected service receives the text of the task.", kk: "Тіркеусіз ашық серверлер. Күйін VVVion сервері тексереді. Қосылған сервиске тапсырма мәтіні жіберіледі." })}</p>
            <ul className="mg-grid">
              {MCP_GALLERY.map((card) => {
                const state = states[card.id];
                const on = activeIds.has(card.endpoint);
                const working = adding === card.endpoint;
                return <li key={card.id} className="mg-card">
                  <div className="flex items-center gap-2.5">
                    <CardMark kind={card.kind} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{card.name}</p>
                      <p className="mg-state" data-state={state?.state ?? "checking"}>{!state || state.state === "checking" ? tx({ ru: "Проверяем", en: "Checking", kk: "Тексерілуде" })
                        : state.state === "ok" ? tx({ ru: `Отвечает, инструментов: ${state.tools}`, en: `Online, tools: ${state.tools}`, kk: `Жауап береді, құралдар: ${state.tools}` })
                        : tx({ ru: "Сейчас не отвечает", en: "Not responding now", kk: "Қазір жауап бермейді" })}</p>
                    </div>
                  </div>
                  <p className="text-sm leading-snug">{tx(card.about)}</p>
                  <p className="text-xs leading-snug text-muted">«{tx(card.example)}»</p>
                  <button type="button" className="press mg-add" data-on={on || undefined} disabled={busy || on || rows.length >= MCP_MAX || state?.state === "down"}
                    aria-label={on ? tx({ ru: `${card.name} подключён`, en: `${card.name} connected`, kk: `${card.name} қосылған` }) : tx({ ru: `Подключить ${card.name}`, en: `Connect ${card.name}`, kk: `${card.name} қосу` })}
                    onClick={() => void change({ action: "add", endpoint: card.endpoint, label: card.name })}>
                    {working ? <Spinner /> : on ? <Check aria-hidden /> : <Plus aria-hidden />}
                    {on ? tx({ ru: "Подключён", en: "Connected", kk: "Қосылған" }) : tx({ ru: "Подключить", en: "Connect", kk: "Қосу" })}
                  </button>
                </li>;
              })}
            </ul>
            <details className="group mt-4 rounded-2xl border border-line px-3" open={url ? true : undefined}>
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <span>{tx({ ru: "Свой сервер", en: "Your own server", kk: "Өз серверіңіз" })}</span><ChevronDown className="size-4 text-muted group-open:rotate-180" aria-hidden />
              </summary>
            <form className="space-y-3 pb-3" onSubmit={(event) => { event.preventDefault(); void change({ action: "add", endpoint: url.trim(), label: name.trim(), token: token || undefined }); }}>
              <input value={name} onChange={(event) => setName(event.target.value)} className="field w-full" maxLength={40} aria-label={tx({ ru: "Название", en: "Name", kk: "Атауы" })} placeholder={tx({ ru: "Название", en: "Name", kk: "Атауы" })} />
              <input value={url} onChange={(event) => { setUrl(event.target.value); setToken(""); }} className="field w-full" maxLength={300} inputMode="url" aria-label="HTTPS" placeholder="https://" spellCheck={false} />
              <input type="password" value={token} onChange={(event) => setToken(event.target.value)} className="field w-full" maxLength={2048} autoComplete="off" aria-label={tokenLabel} placeholder={tokenLabel} />
              <p className="text-xs text-muted">{tx({
                ru: "Нужен сервер Streamable HTTP. Токен уходит только на этот адрес. Инструменты для чтения включатся сразу.",
                en: "Use a Streamable HTTP server. The token goes only to this address. Reading tools are switched on right away.",
                kk: "Streamable HTTP сервері керек. Токен тек осы мекенжайға жіберіледі. Оқу құралдары бірден қосылады.",
              })}</p>
              <button type="submit" className="press min-h-11 w-full rounded-2xl bg-fg px-3 text-sm font-medium text-bg disabled:opacity-50" disabled={busy || !url.trim() || rows.length >= MCP_MAX}>
                {busy ? tx({ ru: "Подождите…", en: "Please wait…", kk: "Күте тұрыңыз…" }) : tx({ ru: "Проверить и добавить", en: "Verify and add", kk: "Тексеру және қосу" })}
              </button>
            </form>
            </details>
          </>}
        </div>
      </section>
    </div>,
    node,
  );
}
