import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, Server, ShieldCheck, Terminal, X } from "lucide-react";
import { toast } from "sonner";
import { probeConnectServer, installConnectServer, getConnectInstallationLog } from "@/lib/social/connect-install";
import { getVpnDesk, type VpnDesk } from "@/lib/social/vpn";
import type { ConnectPlan } from "@/lib/social/connect-plan";
const INITIAL: ConnectPlan = {
  host: "",
  sshPort: 22,
  username: "root",
  secret: "",
  fingerprint: "",
  name: "Connect",
  country: "",
  city: "",
  protocol: "vless",
  port: 443,
  tls: "reality",
  obfs: "salamander",
  sni: "www.microsoft.com",
  handshake: "www.microsoft.com",
  handshakePort: 443,
  certPath: "",
  keyPath: "",
  shortId: "",
};
export function ConnectInstaller({ onDesk }: { onDesk: (desk: VpnDesk) => void }) {
  const [plan, setPlan] = useState(INITIAL),
    [confirmed, setConfirmed] = useState(false),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [job, setJob] = useState(""),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [previous, setPrevious] = useState(""),
    [replace, setReplace] = useState(false),
    [open, setOpen] = useState(false),
    [output, setOutput] = useState(""),
    [logError, setLogError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const terminal = useRef<HTMLPreElement>(null);
  const credentials = useRef<ConnectPlan | null>(null);
  useEffect(() => {
    const node = dialog.current;
    if (open && !node?.open) node?.showModal();
    else if (!open && node?.open) node.close();
  }, [open]);
  useEffect(() => {
    if (terminal.current) terminal.current.scrollTop = terminal.current.scrollHeight;
  }, [output, open]);
  const callback = useRef(onDesk);
  callback.current = onDesk;
  function change(patch: Partial<ConnectPlan>) {
    setPlan((p) => ({ ...p, ...patch, fingerprint: "" }));
    setConfirmed(false);
    setReady(false);
    setPrevious("");
    setReplace(false);
    setError("");
  }
  useEffect(() => {
    if (!job) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const auth = credentials.current;
      const [deskResult, logResult] = await Promise.allSettled([
        getVpnDesk(),
        auth ? getConnectInstallationLog({ data: { plan: auth, nodeId: job } }) : Promise.resolve(null),
      ]);
      if (!active) return;
      const log = logResult.status === "fulfilled" ? logResult.value : null;
      if (log?.lines) setOutput(log.lines);
      setLogError(logResult.status === "rejected" ? "Журнал SSH временно недоступен." : "");
      if (deskResult.status === "fulfilled") {
        const desk = deskResult.value;
        callback.current(desk);
        const node = desk.nodes.find((n) => n.id === job);
        if (!node || (node.agentEnrolled && node.enabled && !node.maintenance)) {
          setStatus(node ? "Сервер готов. Подписки и статистика подключены" : "Сервер удалён из панели");
          credentials.current = null;
          setJob("");
          return;
        }
        setStatus(node.lastError || node.loadNote || "Ожидаем отчёт сервера");
        if (!log?.running && (/Ошибка/i.test(node.loadNote) || log?.failed || (log && node.lastError))) {
          setStatus(node.lastError || (node.loadNote.startsWith("Ошибка") ? node.loadNote : "Установка завершилась с ошибкой"));
          credentials.current = null;
          setJob("");
          return;
        }
      } else {
        setStatus("Панель временно недоступна. Проверяем снова…");
      }
      timer = setTimeout(() => void poll(), 6000);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [job]);
  async function previousLog() {
    setOpen(true);
    setOutput("");
    setLogError("");
    setStatus("Запрашиваем журнал предыдущей установки…");
    try {
      const result = await getConnectInstallationLog({ data: { plan, nodeId: previous } });
      setOutput(result.lines);
      setStatus(result.running ? "Установка ещё выполняется" : "Журнал предыдущей установки");
    } catch (e) {
      setLogError(e instanceof Error ? e.message : "Журнал недоступен");
    }
  }
  async function run(install = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (install) {
        if (!confirmed || !ready) throw Error("Проверьте сервер и подтвердите отпечаток");
        if (previous && !replace) throw Error("Подтвердите переустановку Connect");
        setOpen(true);
        setOutput("");
        setLogError("");
        setStatus("Подключаемся к VPS и запускаем установщик…");
        credentials.current = plan;
        const result = await installConnectServer({ data: { plan, nodeId: previous } });
        setJob(result.nodeId);
        setStatus("Установка запущена. Сборка со счётчиками может занять несколько минут");
        setPlan((p) => ({ ...p, secret: "" }));
        setReady(false);
        setPrevious("");
        setReplace(false);
      } else {
        const result = await probeConnectServer({ data: plan });
        setPlan((p) => ({ ...p, fingerprint: result.fingerprint }));
        setReady(result.ready);
        setPrevious(result.previous);
        setReplace(false);
        if ("diagnostic" in result && result.diagnostic) setError(result.diagnostic);
        if ("active" in result && result.active)
          setStatus("На VPS уже работает зарегистрированный узел Connect. Доступен его журнал.");
        if (result.ready) toast.success("SSH и условия установки проверены");
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Сервер не ответил";
      setError(message);
      if (install) {
        credentials.current = null;
        setStatus("Установка не запустилась");
        setLogError(message);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-4 min-w-0 rounded-3xl border border-line bg-elev p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent">
          <Server className="size-5" />
        </span>
        <div>
          <h3 className="font-medium">Установить Connect на VPS</h3>
          <p className="text-xs text-muted">sing-box · персональные ключи · учёт трафика</p>
        </div>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        Отдельный Debian/Ubuntu VPS с systemd, Python 3, SSH root, от 1 ГБ памяти и 3 ГБ свободного
        места. Данные SSH используются для установки и чтения журнала в этой сессии.
      </p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(ready);
        }}
      >
        <fieldset disabled={busy || Boolean(job)} className="min-w-0 space-y-3 disabled:opacity-60">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field
              label="IP или домен VPS"
              value={plan.host}
              onChange={(v) => change({ host: v })}
            />
            <Field
              label="Название локации"
              value={plan.name}
              onChange={(v) => change({ name: v })}
            />
            <Field
              label="SSH-порт"
              value={String(plan.sshPort)}
              type="number"
              onChange={(v) => change({ sshPort: Number(v) })}
            />
            <Field
              label="SSH-пользователь"
              value={plan.username}
              onChange={(v) => change({ username: v })}
            />
          </div>
          <label className="block text-xs text-muted">
            Пароль или приватный SSH-ключ
            <textarea
              autoComplete="off"
              spellCheck={false}
              className="field mt-1 min-h-20 font-mono text-sm [-webkit-text-security:disc]"
              value={plan.secret}
              onChange={(e) => change({ secret: e.target.value })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-muted">
              Протокол
              <select
                className="field mt-1"
                value={plan.protocol}
                onChange={(e) =>
                  change({
                    protocol: e.target.value as "vless" | "hy2",
                    tls: e.target.value === "hy2" ? "pinned" : "reality",
                  })
                }
              >
                <option value="vless">VLESS</option>
                <option value="hy2">Hysteria 2 (HY2)</option>
              </select>
            </label>
            <Field
              label={plan.protocol === "hy2" ? "Порт UDP" : "Порт TCP"}
              type="number"
              value={String(plan.port)}
              onChange={(v) => change({ port: Number(v) })}
            />
          </div>
          {plan.protocol === "vless" ? (
            <label className="block text-xs text-muted">
              Защита
              <select
                className="field mt-1"
                value={plan.tls}
                onChange={(e) => change({ tls: e.target.value as ConnectPlan["tls"] })}
              >
                <option value="reality">Reality · TLS-маскировка</option>
                <option value="certificate">TLS · свой сертификат</option>
              </select>
            </label>
          ) : null}
          {plan.protocol === "hy2" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-muted">
                Обфускация UDP
                <select className="field mt-1" value={plan.obfs}
                  onChange={(event) => change({ obfs: event.target.value as ConnectPlan["obfs"] })}>
                  <option value="none">Без обфускации</option>
                  <option value="salamander">Salamander</option>
                  <option value="gecko">Gecko · экспериментальный</option>
                </select>
              </label>
              <label className="block text-xs text-muted">
                Сертификат TLS
                <select className="field mt-1" value={plan.tls}
                  onChange={(event) => change({ tls: event.target.value as ConnectPlan["tls"] })}>
                  <option value="pinned">Создать на VPS · SHA-256</option>
                  <option value="certificate">Использовать свой сертификат</option>
                </select>
              </label>
              <p className="text-xs leading-relaxed text-muted sm:col-span-2">
                {plan.obfs === "gecko"
                  ? "Gecko требует поддержки на клиенте, например sing-box 1.14+ или Hysteria 2.9.2+."
                  : plan.obfs === "salamander" ? "Пароль для Salamander создаётся на VPS и добавляется в подписку." : "Обычный транспорт QUIC без дополнительной обфускации."}
                {plan.obfs !== "none" ? " В этом режиме порт не обслуживает обычный HTTP/3." : null}
              </p>
            </div>
          ) : null}
          <Field
            label="SNI · имя TLS-сервера"
            value={plan.sni}
            onChange={(v) =>
              change({ sni: v, ...(plan.handshake === plan.sni ? { handshake: v } : {}) })
            }
          />
          {plan.tls === "reality" ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Reality · адрес handshake"
                  value={plan.handshake}
                  onChange={(v) => change({ handshake: v })}
                />
                <Field
                  label="Reality · порт handshake"
                  type="number"
                  value={String(plan.handshakePort)}
                  onChange={(v) => change({ handshakePort: Number(v) })}
                />
              </div>
              <Field
                label="Short ID · пусто — создать автоматически"
                value={plan.shortId}
                onChange={(v) => change({ shortId: v })}
              />
              <p className="text-xs leading-relaxed text-muted">
                Выберите доступный TLS 1.3 сайт, соответствующий SNI. Ключи Reality создаются на
                VPS. Доступность зависит от сети и выбранного сервера.
              </p>
            </>
          ) : plan.tls === "pinned" ? (
            <p className="text-xs leading-relaxed text-muted">
              VPS создаст собственный сертификат для указанного SNI. Используйте клиент, который
              проверяет pinSHA256 в ссылках Hysteria 2. Если приложение игнорирует отпечаток,
              выберите свой доверенный сертификат. При замене сертификата обновите ссылку.
            </p>
          ) : (
            <>
              <Field
                label="Путь к TLS-сертификату на VPS"
                value={plan.certPath}
                placeholder="/etc/letsencrypt/live/example.com/fullchain.pem"
                onChange={(v) => change({ certPath: v })}
              />
              <Field
                label="Путь к приватному ключу TLS на VPS"
                value={plan.keyPath}
                placeholder="/etc/letsencrypt/live/example.com/privkey.pem"
                onChange={(v) => change({ keyPath: v })}
              />
              <p className="text-xs leading-relaxed text-muted">
                Нужен действующий сертификат для SNI на этом VPS. Проверка TLS у клиентов остаётся
                включённой.
              </p>
            </>
          )}
          <details className="rounded-2xl bg-subtle p-3">
            <summary className="cursor-pointer text-sm text-muted">Страна и город</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Страна" value={plan.country} onChange={(v) => change({ country: v })} />
              <Field label="Город" value={plan.city} onChange={(v) => change({ city: v })} />
            </div>
          </details>
          {plan.fingerprint ? (
            <div className="rounded-2xl border border-line p-3">
              <p className="flex items-center gap-2 text-sm">
                <ShieldCheck className="size-4" />
                Отпечаток SSH-сервера
              </p>
              <code className="mt-2 block break-all text-xs">{plan.fingerprint}</code>
              <label className="mt-2 flex min-h-11 items-start gap-2 py-2 text-sm">
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>
                  Я сверил отпечаток. Это отдельный VPS; разрешаю установку sing-box и агента
                  Connect.
                </span>
              </label>
            </div>
          ) : null}
          {previous ? (
            <div className="space-y-2 rounded-2xl border border-line bg-subtle p-3 text-sm">
              <p>{ready ? "Найдена незавершённая установка VVVion Connect." : "На VPS найдена установка Connect. Откройте её журнал."}</p>
              <button type="button" className="press min-h-11 text-accent" onClick={() => void previousLog()}>
                Открыть журнал предыдущей установки
              </button>
              {ready ? <label className="flex min-h-11 items-start gap-2">
                <input type="checkbox" className="mt-1" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                <span>Переустановить Connect. Предыдущие файлы останутся в резервной папке на VPS.</span>
              </label> : null}
            </div>
          ) : null}
          <button
            type="submit"
            disabled={(Boolean(plan.fingerprint) && !confirmed) || (ready && Boolean(previous) && !replace)}
            className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40"
          >
            {busy ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : ready ? (
              <Check className="size-4" />
            ) : (
              <ShieldCheck className="size-4" />
            )}
            {busy
              ? "Проверяем…"
              : ready
                ? previous ? "Переустановить Connect" : "Установить и подключить к панели"
                : plan.fingerprint
                  ? "Проверить SSH и свободный сервер"
                  : "Получить отпечаток SSH"}
          </button>
        </fieldset>
      </form>
      {status ? (
        <button type="button" className="press mt-2 flex min-h-11 items-center gap-2 text-sm text-accent" onClick={() => setOpen(true)}>
          <Terminal className="size-4" /> Журнал установки
        </button>
      ) : null}
      <dialog ref={dialog} aria-labelledby="connect-terminal-title" onClose={() => setOpen(false)}
        className="m-auto max-h-[90dvh] w-[min(94vw,48rem)] max-w-none overflow-hidden rounded-3xl border border-line bg-elev p-0 text-fg shadow-[var(--shadow)] backdrop:bg-black/60">
        <div className="flex items-center justify-between gap-3 border-b border-line p-3 sm:px-5">
          <h3 id="connect-terminal-title" className="flex items-center gap-2 font-medium">
            <Terminal className="size-5 text-accent" /> Терминал Connect
          </h3>
          <button type="button" aria-label="Закрыть журнал" onClick={() => setOpen(false)}
            className="press grid size-11 shrink-0 place-items-center rounded-xl border border-line"><X className="size-5" /></button>
        </div>
        <div className="space-y-2 p-3 sm:p-5">
          <p role="status" className="flex items-center gap-2 text-sm">
            {job ? <LoaderCircle className="size-4 shrink-0 animate-spin text-accent" /> : null}
            {status}
          </p>
          {logError ? <p role="alert" className="text-sm text-danger">{logError}</p> : null}
          <pre ref={terminal} tabIndex={0} aria-label="Вывод установки"
            className="select-text h-[min(52dvh,26rem)] overflow-auto whitespace-pre-wrap break-all rounded-xl bg-[#101411] p-3 font-mono text-xs leading-relaxed text-[#bcebc9]">
            {output || "Ожидаем вывод с VPS…"}
          </pre>
        </div>
      </dialog>
      {status ? (
        <p role="status" className="mt-3 flex items-start gap-2 text-sm text-muted">
          {job ? <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin" /> : null}
          {status}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          <FriendlyErrorText error={error} />
        </p>
      ) : null}
      <p className="mt-3 text-xs leading-relaxed text-faint">
        Если используется внешний firewall хостинга, откройте выбранный TCP/UDP-порт. Сервер
        появится в подписке после применения клиентов и первого успешного отчёта.
      </p>
    </section>
  );
}
function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="block min-w-0 text-xs text-muted">
      {label}
      <input
        className="field mt-1 w-full min-w-0"
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
