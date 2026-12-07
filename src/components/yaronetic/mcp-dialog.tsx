import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, KeyRound, Plug, RefreshCw, Trash2, X } from "lucide-react";
import { pushBackLayer } from "@/lib/app-back";
import { MCP_SETTINGS_CHANGED, loadMcp, type AccountMcpChange, type AccountMcpLink } from "@/lib/ai/mcp";
import { getMcpSettings, updateMcpSettings } from "@/lib/ai/mcp-probe";
import { ui } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";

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
        const tabOrder = Array.from(pane.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), summary"))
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
    MCP_LIMIT: { ru: "Можно подключить не более четырёх серверов.", en: "You can connect up to four servers.", kk: "Төрт серверге дейін қосуға болады." },
    MCP_PROBE_FAILED: { ru: "Проверка не прошла. Проверьте адрес, доступ и Bearer-токен.", en: "Check failed. Verify the endpoint, access and Bearer token.", kk: "Тексеру сәтсіз. Мекенжайды, рұқсатты және Bearer токенін тексеріңіз." },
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
        className="vv-sheet vv-sheet--layout flex max-h-[min(100dvh,40rem)] w-full max-w-lg flex-col overflow-hidden" onClick={(event) => event.stopPropagation()}>
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-line px-3 py-3 sm:px-5">
          <button ref={firstRef} type="button" className="press inline-flex size-11 shrink-0 items-center justify-center rounded-2xl text-fg" aria-label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} onClick={onBack}>
            <ChevronLeft className="size-6" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 pt-1">
            <h2 id="mcp-title" className="text-base font-medium">MCP</h2>
            <p className="text-sm text-muted">{tx({
              ru: "Серверы и выбранные инструменты синхронизируются через аккаунт VVVion.",
              en: "Servers and selected tools sync through your VVVion account.",
              kk: "Серверлер мен таңдалған құралдар VVVion есептік жазбасы арқылы синхрондалады.",
            })}</p>
          </div>
          <button type="button" className="press inline-flex size-11 shrink-0 items-center justify-center rounded-2xl border border-line text-muted" aria-label={ui(lang, "close")} onClick={onClose}>
            <X className="size-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5" aria-busy={!!ownerId && busy}>
          {!ownerId ? <p className="text-sm text-muted">{tx({ ru: "Войдите, чтобы настроить MCP.", en: "Sign in to set up MCP.", kk: "MCP баптау үшін кіріңіз." })}</p> : <>
            {error ? <p className="mb-3 text-sm text-danger" role="alert">{tx(messages[error] ?? messages.MCP_LOAD_FAILED)}</p> : null}
            <ul className="flex flex-col gap-3">
              {rows.map((row) => (
                <li key={row.id} className="min-w-0 space-y-2 rounded-2xl border border-line p-3">
                  <div className="flex items-center gap-1.5">
                    <Plug className="size-4 shrink-0 text-muted" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{row.label}</p>
                      <p className="truncate text-xs text-muted" title={row.endpoint}>{hostOf(row.endpoint)}</p>
                    </div>
                    <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted" aria-label={refreshLabel} disabled={busy} onClick={() => void change({ action: "refresh", id: row.id, revision: row.revision })}><RefreshCw className="size-4" aria-hidden /></button>
                    <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted" aria-label={ui(lang, "delete")} disabled={busy} onClick={() => void change({ action: "remove", id: row.id, revision: row.revision })}><Trash2 className="size-4" aria-hidden /></button>
                  </div>
                  <p className={row.status === "ready" ? "text-xs text-muted" : "text-xs text-danger"}>
                    {row.status === "ready" ? tx({ ru: "Проверен", en: "Verified", kk: "Тексерілді" }) : tx({ ru: "Ошибка проверки", en: "Check failed", kk: "Тексеру қатесі" })}
                    {" · "}{row.authenticated ? "Bearer" : tx({ ru: "Без токена", en: "No token", kk: "Токен жоқ" })}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" checked={row.enabled} disabled={busy} onChange={(event) => preferences(row, { enabled: event.target.checked })} />
                      {tx({ ru: "Подключён", en: "Enabled", kk: "Қосулы" })}
                    </label>
                    <label className="flex min-h-11 flex-wrap items-center gap-2">
                      {tx({ ru: "Вызовы:", en: "Calls:", kk: "Шақырулар:" })}
                      <select className="h-11 max-w-full rounded-xl border border-line bg-bg px-2" value={row.mode} disabled={busy} onChange={(event) => preferences(row, { mode: event.target.value === "always" ? "always" : "auto" })}>
                        <option value="auto">{tx({ ru: "По запросу", en: "On mention", kk: "Аталған кезде" })}</option>
                        <option value="always">{tx({ ru: "Всегда доступны", en: "Always available", kk: "Әрдайым қолжетімді" })}</option>
                      </select>
                    </label>
                  </div>
                  {row.tools.length ? <details>
                    <summary className="min-h-11 cursor-pointer py-2.5 text-sm">{tx({ ru: "Инструменты", en: "Tools", kk: "Құралдар" })} ({row.enabledTools.length}/{row.tools.length})</summary>
                    {row.tools.map((tool) => <label key={tool} className="flex min-h-11 items-center gap-2 text-xs">
                      <input type="checkbox" disabled={busy || !row.readOnlyTools.includes(tool)} checked={row.enabledTools.includes(tool)} onChange={(event) => preferences(row, { enabledTools: event.target.checked ? [...row.enabledTools, tool] : row.enabledTools.filter((item) => item !== tool) })} />
                      <span className="break-all">{tool}</span>
                      {!row.readOnlyTools.includes(tool) ? <span className="text-muted">{tx({ ru: "Не только чтение", en: "Not read-only", kk: "Тек оқу емес" })}</span> : null}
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
            <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); void change({ action: "add", endpoint: url.trim(), label: name.trim(), token: token || undefined }); }}>
              <input value={name} onChange={(event) => setName(event.target.value)} className="field w-full" maxLength={40} aria-label={tx({ ru: "Название", en: "Name", kk: "Атауы" })} placeholder={tx({ ru: "Название", en: "Name", kk: "Атауы" })} />
              <input value={url} onChange={(event) => { setUrl(event.target.value); setToken(""); }} className="field w-full" maxLength={300} inputMode="url" aria-label="HTTPS" placeholder="https://" spellCheck={false} />
              <input type="password" value={token} onChange={(event) => setToken(event.target.value)} className="field w-full" maxLength={2048} autoComplete="off" aria-label={tokenLabel} placeholder={tokenLabel} />
              <p className="text-xs text-muted">{tx({
                ru: "Токен отправляется только на указанный адрес. Перед добавлением сервер проверяется. Затем выберите инструменты только для чтения.",
                en: "The token is sent only to this endpoint. The server is checked before adding. Then select its read-only tools.",
                kk: "Токен тек көрсетілген мекенжайға жіберіледі. Сервер қосылғанға дейін тексеріледі. Содан кейін тек оқуға арналған құралдарды таңдаңыз.",
              })}</p>
              <button type="submit" className="press min-h-11 w-full rounded-2xl bg-fg px-3 text-sm font-medium text-bg disabled:opacity-50" disabled={busy || !url.trim() || rows.length >= 4}>
                {busy ? tx({ ru: "Подождите…", en: "Please wait…", kk: "Күте тұрыңыз…" }) : tx({ ru: "Проверить и добавить", en: "Verify and add", kk: "Тексеру және қосу" })}
              </button>
            </form>
          </>}
        </div>
      </section>
    </div>,
    node,
  );
}
