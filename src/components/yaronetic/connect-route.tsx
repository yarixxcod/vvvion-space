import { useState } from "react";
import { toast } from "sonner";
import { probeConnectServer, refreshConnectAgent } from "@/lib/social/connect-install";
import type { ConnectPlan } from "@/lib/social/connect-plan";
import { rollbackVpnRoute, saveVpnRoute, getVpnDesk, type VpnDesk, type VpnNode } from "@/lib/social/vpn";

function routeStatus(node: VpnNode): string {
  if (!node.agentEnrolled) return "Сначала должен ответить агент. Потом фильтр уедет на сервер сам.";
  if (node.routeError) return node.routeError;
  if (node.routeRev > node.routeAppliedRev && node.agentRev < 2)
    return "Фильтр сохранён. Агент на сервере ещё старый: обновите его один раз ниже, конфиг подхватится сам.";
  if (node.routeRev > node.routeAppliedRev)
    return "Сохранено. Агент проверит sing-box и применит в течение минуты. Если конфиг с ошибкой, рабочий вариант останется.";
  if (node.routeRev > 0) return "Применено. Подписки и пользователи не менялись.";
  return "Сейчас трафик выходит напрямую, без фильтра доменов.";
}

export function ConnectRouteButton({
  node,
  disabled,
  onDesk,
}: {
  node: VpnNode;
  disabled: boolean;
  onDesk: (desk: VpnDesk) => void;
}) {
  const [open, setOpen] = useState(false);
  const pending = node.agentEnrolled && (node.routeRev > node.routeAppliedRev || Boolean(node.routeError));
  return (
    <>
      <button
        type="button"
        disabled={disabled || !node.agentEnrolled}
        title={node.agentEnrolled ? "Фильтр доменов и исходящая ссылка" : "Конфиг откроется, когда агент запишет сервер"}
        className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
        onClick={() => setOpen(true)}
      >
        Конфиг{pending ? " ·" : ""}
      </button>
      {open ? (
        <ConnectRouteSheet
          key={`${node.routeRev}:${node.outboundLabel}:${node.route.final}`}
          node={node}
          onClose={() => setOpen(false)}
          onDesk={(desk) => {
            onDesk(desk);
          }}
        />
      ) : null}
    </>
  );
}

function ConnectRouteSheet({
  node,
  onClose,
  onDesk,
}: {
  node: VpnNode;
  onClose: () => void;
  onDesk: (desk: VpnDesk) => void;
}) {
  const [block, setBlock] = useState(node.route.block.join("\n"));
  const [proxy, setProxy] = useState(node.route.proxy.join("\n"));
  const [finalProxy, setFinalProxy] = useState(node.route.final === "proxy");
  const [outbound, setOutbound] = useState("");
  const [clearOutbound, setClearOutbound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [host, setHost] = useState(node.host);
  const [sshPort, setSshPort] = useState("22");
  const [secret, setSecret] = useState("");
  const [fingerprint, setFingerprint] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  async function run(task: () => Promise<VpnDesk | void>, ok: string) {
    if (busy) return;
    setBusy(true);
    try {
      const next = await task();
      if (next) onDesk(next);
      toast(ok);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не получилось");
    } finally {
      setBusy(false);
    }
  }

  function plan(): ConnectPlan {
    return {
      host: host.trim(),
      sshPort: Number(sshPort) || 22,
      username: "root",
      secret,
      fingerprint,
      name: node.name.slice(0, 32) || "Connect",
      country: node.country,
      city: node.city,
      protocol: "vless",
      port: 443,
      tls: "reality",
      obfs: "none",
      sni: "www.microsoft.com",
      handshake: "www.microsoft.com",
      handshakePort: 443,
      certPath: "",
      keyPath: "",
      shortId: "",
    };
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Конфиг ${node.name}`}
        className="max-h-[min(92dvh,44rem)] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-line bg-elev px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-[var(--shadow)] sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-medium">Конфиг · {node.name}</h3>
            <p className="mt-1 text-[13px] text-muted">{routeStatus(node)}</p>
          </div>
          <button type="button" className="press h-9 rounded-lg border border-line px-2 text-xs" onClick={onClose}>
            Закрыть
          </button>
        </div>
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                saveVpnRoute({
                  data: {
                    id: node.id,
                    block,
                    proxy,
                    final: finalProxy ? "proxy" : "direct",
                    outbound,
                    clearOutbound,
                  },
                }),
              "Конфиг сохранён. Агент применит его сам",
            );
          }}
        >
          <label className="block text-xs text-faint">
            Не пускать эти домены
            <textarea
              className="field mt-1 min-h-24 font-mono text-xs"
              value={block}
              maxLength={8000}
              placeholder={"ads.example.com\ndoubleclick.net"}
              onChange={(event) => setBlock(event.target.value)}
            />
          </label>
          <label className="block text-xs text-faint">
            Эти домены пустить через ссылку
            <textarea
              className="field mt-1 min-h-20 font-mono text-xs"
              value={proxy}
              maxLength={8000}
              placeholder="one.example"
              onChange={(event) => setProxy(event.target.value)}
            />
          </label>
          <div className="rounded-2xl border border-line bg-bg p-3">
            <p className="text-xs text-faint">Исходящая ссылка</p>
            <p className="mt-1 text-sm">{clearOutbound ? "Будет убрана" : node.outboundLabel || "Не задана, выход прямой"}</p>
            <input
              className="field mt-2 font-mono text-xs"
              value={outbound}
              autoComplete="off"
              spellCheck={false}
              placeholder="Новая vless:// или hy2://, если нужно заменить"
              onChange={(event) => {
                setOutbound(event.target.value);
                if (event.target.value.trim()) setClearOutbound(false);
              }}
            />
            <label className="mt-2 flex items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={finalProxy}
                onChange={(event) => setFinalProxy(event.target.checked)}
              />
              Весь остальной трафик тоже через эту ссылку
            </label>
            {node.outboundLabel ? (
              <label className="mt-2 flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={clearOutbound}
                  onChange={(event) => {
                    setClearOutbound(event.target.checked);
                    if (event.target.checked) setOutbound("");
                  }}
                />
                Убрать текущую ссылку
              </label>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40"
            >
              Сохранить
            </button>
            <button
              type="button"
              disabled={busy || !node.routeHasPrev}
              className="press h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
              onClick={() => void run(() => rollbackVpnRoute({ data: node.id }), "Откатил к предыдущему конфигу")}
            >
              Откатить
            </button>
          </div>
        </form>
        <div className="mt-4 border-t border-line pt-3">
          <p className="text-sm font-medium">Обновить агент</p>
          <p className="mt-1 text-[13px] text-muted">
            Нужно один раз, если сервер ставился раньше. Пользователи, сертификат и текущий sing-box не трогаем.
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <input
              className="field col-span-2"
              value={host}
              placeholder="IP сервера"
              onChange={(event) => {
                setHost(event.target.value);
                setFingerprint("");
                setConfirmed(false);
              }}
            />
            <input
              className="field"
              inputMode="numeric"
              value={sshPort}
              aria-label="Порт SSH"
              onChange={(event) => setSshPort(event.target.value.replace(/[^\d]/g, "").slice(0, 5))}
            />
          </div>
          <input
            className="field mt-2"
            type="password"
            autoComplete="off"
            value={secret}
            placeholder="Пароль root или ключ SSH"
            onChange={(event) => setSecret(event.target.value)}
          />
          {fingerprint ? (
            <label className="mt-2 flex items-start gap-2 text-xs text-muted">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              <span>Отпечаток SSH: {fingerprint}</span>
            </label>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !secret || !host.trim()}
              className="press h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
              onClick={() => {
                setBusy(true);
                void probeConnectServer({ data: { ...plan(), fingerprint: "" } })
                  .then((next) => {
                    setFingerprint(next.fingerprint);
                    setConfirmed(false);
                    toast("Сверьте отпечаток и подтвердите");
                  })
                  .catch((err: unknown) => toast.error(err instanceof Error ? err.message : "SSH не открылся"))
                  .finally(() => setBusy(false));
              }}
            >
              Проверить SSH
            </button>
            <button
              type="button"
              disabled={busy || !confirmed || !fingerprint}
              className="press h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
              onClick={() =>
                void run(async () => {
                  await refreshConnectAgent({ data: { plan: plan(), nodeId: node.id } });
                  setSecret("");
                  return getVpnDesk();
                }, "Агент обновлён")
              }
            >
              Обновить агент
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
