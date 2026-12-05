import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminActionDialog } from "@/components/yaronetic/admin-action-dialog";
import { adminDate } from "@/lib/admin-date";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { useLang, useTx } from "@/lib/lang";
import { SecretInput } from "@/components/yaronetic/secret-input";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { MEGA_GIB, megaBytesAvailable } from "@/lib/social/mega-capacity";
import { checkMegaNode, checkMegaNodeDomain, installMegaNode, listMegaNodes, puttyMegaScript, removeMegaNode, saveMegaNode, setMegaNodeFloor, trustMegaHost, type MegaNodePublic } from "@/lib/social/mega";

const DNS = { none: "Без домена", pending: "Ожидаем A-запись", ok: "DNS подтверждён", mismatch: "Проверьте DNS" } as const;
const TLS = { none: "Устаревший агент", pinned: "Закреплённый сертификат", letsencrypt: "Let’s Encrypt" } as const;

const STATUS = { new: "Не поставлен", ready: "Работает", error: "Не отвечает" } as const;

export function MegaAdmin() {
  const lang = useLang();
  const tx = useTx();
  const [loadFailed, setLoadFailed] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<MegaNodePublic | null>(null);
  const [domainError, setDomainError] = useState(false);
  const [nodes, setNodes] = useState<MegaNodePublic[] | null>(null);
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [domain, setDomain] = useState("");
  const [withoutDomain, setWithoutDomain] = useState(false);
  const [sshUser, setSshUser] = useState("root");
  const [sshPort, setSshPort] = useState("22");
  const [password, setPassword] = useState("");
  const [diskName, setDiskName] = useState("");
  const [agentPort, setAgentPort] = useState("8742");
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editHost, setEditHost] = useState("");
  const [editDomain, setEditDomain] = useState("");
  const [floorId, setFloorId] = useState<string | null>(null);
  const [floor, setFloor] = useState("");
  const [editUser, setEditUser] = useState("root");
  const [editSsh, setEditSsh] = useState("22");
  const [editPassword, setEditPassword] = useState("");
  const [editDisk, setEditDisk] = useState("");
  const [editPort, setEditPort] = useState("8742");
  const [script, setScript] = useState("");

  function load() {
    setLoadFailed(false);
    void listMegaNodes().then(setNodes).catch(() => setLoadFailed(true));
  }
  useEffect(load, []);

  async function run(task: () => Promise<MegaNodePublic[]>, ok: string) {
    if (busy) return;
    setBusy(true);
    try {
      setNodes(await task());
      toast(ok);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не получилось");
      await listMegaNodes().then(setNodes).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  function edit(node: MegaNodePublic) {
    setFloorId(null);
    setEditId(node.id);
    setEditName(node.name);
    setEditHost(node.host);
    setEditDomain(node.domain || "");
    setEditUser(node.sshUser);
    setEditSsh(String(node.sshPort));
    setEditDisk(node.diskName);
    setEditPort(String(node.agentPort));
    setEditPassword("");
  }

  if (loadFailed) return <SectionUnavailable network={false} retry={load} />;

  return (
    <section>
      <h3 className="text-sm font-medium">Мегадиск</h3>
      <p className="mt-1 text-[13px] text-muted">
        Добавьте сервер по SSH или через одноразовый скрипт PuTTY.
      </p>
      <div className="mt-3 rounded-2xl border border-line bg-bg p-3">
        <button
          type="button"
          disabled={busy}
          className="press h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
          onClick={() => {
            if (busy) return;
            setBusy(true);
            void puttyMegaScript({ data: { origin: window.location.origin } })
              .then((next) => {
                setScript(next.script);
                toast("Скрипт готов. Он действует 30 минут и один раз.");
              })
              .catch((err: unknown) => toast.error(err instanceof Error ? err.message : "Скрипт не собрался"))
              .finally(() => setBusy(false));
          }}
        >
          Скрипт для PuTTY
        </button>
        {script ? (
          <>
            <textarea className="field mt-2 min-h-36 font-mono text-xs" readOnly value={script} />
            <button
              type="button"
              className="press mt-2 h-9 rounded-lg bg-accent px-3 text-xs font-medium text-accent-fg"
              onClick={() => void navigator.clipboard.writeText(script).then(() => toast("Скрипт скопирован"), () => toast.error("Не скопировалось"))}
            >
              Копировать
            </button>
            <p className="mt-2 text-[13px] text-muted">Запустите скрипт на сервере от root. Узел без домена передаёт файлы через сайт.</p>
          </>
        ) : null}
      </div>
      {nodes === null ? <PageLoader compact /> : null}
      <ul className="mt-3 space-y-2">
        {(nodes ?? []).map((node) => {
          const available = node.free !== null && node.reserved !== null && node.floor !== null
            ? megaBytesAvailable({ free: node.free, reserved: node.reserved, floor: node.floor }) : null;
          const full = available === 0;
          const nearFloor = available !== null && available > 0 && available <= MEGA_GIB;
          return <li key={node.id} className="rounded-2xl border border-line bg-bg px-3 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{node.name}</p>
                <p className="truncate text-xs text-faint">
                  {node.sshUser}@{node.host}:{node.sshPort} · {node.diskName} · порт {node.agentPort}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-muted">{STATUS[node.status]}</span>
            </div>
            <div className="mt-2 space-y-1 text-xs text-muted">
              <p>{node.domain || DNS.none}{node.domain ? ` · ${DNS[node.domainStatus]}` : ""}{node.domainDetail ? ` · ${node.domainDetail}` : ""}</p>
              <p>
                {node.agentVersion ? `Агент v${node.agentVersion} · ${TLS[node.tlsMode]}` : node.status === "ready" ? "Устаревший агент · HTTP · обновите агент" : "Агент ожидает установки"}
                {node.certExpiresAt ? ` · сертификат до ${adminDate(node.certExpiresAt, lang, true)}` : ""}
              </p>
              {node.tlsMode !== "letsencrypt" || node.domainStatus !== "ok" ? (
                <p>Файлы передаются через сайт.</p>
              ) : null}
              <p>Занято файлами {sizeLabel(node.used)} · подписок {node.subscribers}</p>
              {node.total !== null && node.free !== null && node.reserved !== null && node.floor !== null ? (
                <p>Всего {sizeLabel(node.total)} · свободно {sizeLabel(node.free)} · резерв {sizeLabel(node.reserved)} · запас {sizeLabel(node.floor)}</p>
              ) : null}
              {node.healthAt ? <p>Замер {adminDate(node.healthAt, lang, true)}</p> : null}
              {full || nearFloor ? (
                <p role="status" className="text-amber-600 dark:text-amber-400">
                  {full ? "Свободное место зарезервировано или достигнут запас. Скачивание и удаление доступны." : "Свободное место приближается к запасу."}
                </p>
              ) : null}
              {node.detail ? <p>{node.detail}</p> : null}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button" disabled={busy}
                className="press h-9 rounded-lg bg-accent px-2 text-xs font-medium text-accent-fg disabled:opacity-40"
                onClick={() => {
                  const replace = node.status !== "new" || node.agentVersion > 0 || node.detail.includes("Агент уже установлен");
                  if (replace && !window.confirm("Обновить агент? Текущая передача может прерваться, файлы сохранятся.")) return;
                  void run(() => installMegaNode({ data: { id: node.id, replace } }), "Агент установлен");
                }}>
                {node.status !== "new" || node.agentVersion ? "Обновить агент" : "Установить агент"}
              </button>
              {/SHA256:/.test(node.detail) ? (
                <button
                  type="button"
                  disabled={busy}
                  className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                  onClick={() => {
                    const fingerprint = /SHA256:[A-Za-z0-9+/]+/.exec(node.detail)?.[0] || "";
                    void run(() => trustMegaHost({ data: { id: node.id, fingerprint } }), "Отпечаток сохранён");
                  }}
                >
                  Это мой сервер
                </button>
              ) : null}
              <button type="button" disabled={busy} className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40" onClick={() => void run(() => checkMegaNode({ data: node.id }), "Проверено")}>
                Проверить
              </button>
              <button
                type="button"
                disabled={busy}
                className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                onClick={() => edit(node)}
              >
                {node.domain ? "Изменить" : "Изменить / добавить домен"}
              </button>
              {node.domain ? (
                <button type="button" disabled={busy} className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                  onClick={() => void run(() => checkMegaNodeDomain({ data: node.id }), "Проверка DNS выполнена")}>
                  Проверить DNS снова
                </button>
              ) : null}
              <button type="button" disabled={busy} className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                onClick={() => {
                  setEditId(null);
                  setFloorId(node.id);
                  setFloor(node.floorOverride ? String(node.floorOverride / MEGA_GIB) : "");
                }}>
                Настроить запас
              </button>
              {node.status === "ready" ? (
                <button type="button" disabled={busy} className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                  onClick={() => {
                    if (!window.confirm("Сменить ключ узла? Выданные ссылки и текущая передача могут прерваться.")) return;
                    void run(() => installMegaNode({ data: { id: node.id, rotate: true } }), "Ключ узла сменён");
                  }}>
                  Сменить ключ узла
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                className="press h-9 rounded-lg border border-red-500/40 px-2 text-xs text-red-500 disabled:opacity-40"
                aria-expanded={removeTarget?.id === node.id}
                onClick={() => setRemoveTarget(node)}
              >
                Убрать
              </button>
            </div>
            {removeTarget?.id === node.id ? (
              <AdminActionDialog
                danger
                title={tx({ ru: "Убрать сервер из панели?", en: "Remove this server from the panel?", kk: "Серверді панельден жою керек пе?" })}
                confirmLabel={tx({ ru: "Убрать сервер", en: "Remove server", kk: "Серверді жою" })}
                onCancel={() => setRemoveTarget(null)}
                onConfirm={() => {
                  setRemoveTarget(null);
                  void run(() => removeMegaNode({ data: removeTarget.id }), tx({ ru: "Сервер убран", en: "Server removed", kk: "Сервер жойылды" }));
                }}
              >
                <p><strong>{removeTarget.name} · {removeTarget.host}</strong></p>
                <p>{tx({ ru: "Если на узле есть файлы, он останется в панели.", en: "The node stays in the panel if it still holds files.", kk: "Түйінде файлдар болса, ол панельде қалады." })}</p>
              </AdminActionDialog>
            ) : null}
            {floorId === node.id ? (
              <form className="mt-3 space-y-2" onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  const next = await setMegaNodeFloor({ data: { id: node.id, floor: floor ? Math.round(Number(floor) * MEGA_GIB) : null } });
                  setFloorId(null);
                  return next;
                }, "Запас обновлён");
              }}>
                <label className="block text-xs text-faint">
                  Запас свободного места, ГиБ
                  <input className="field mt-1" type="number" min={1} step="any" value={floor}
                    onChange={(event) => setFloor(event.target.value)} placeholder="Автоматически: от 5 ГиБ или 10% диска" />
                </label>
                <button type="submit" disabled={busy} className="press h-9 rounded-lg bg-accent px-3 text-xs font-medium text-accent-fg disabled:opacity-40">Сохранить запас</button>
                <button type="button" className="press ml-2 h-9 rounded-lg border border-line px-3 text-xs" onClick={() => setFloorId(null)}>Отмена</button>
              </form>
            ) : null}
            {editId === node.id ? (
              <form
                className="mt-3 space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const next = await saveMegaNode({
                      data: {
                        id: node.id,
                        name: editName,
                        host: editHost,
                        domain: editDomain,
                        sshUser: editUser,
                        sshPort: Number(editSsh),
                        password: editPassword,
                        diskName: editDisk,
                        agentPort: Number(editPort),
                      },
                    });
                    setEditId(null);
                    setEditPassword("");
                    return next;
                  }, "Данные диска записаны");
                }}
              >
                <label className="block text-xs text-faint">
                  Название
                  <input className="field mt-1" value={editName} maxLength={40} onChange={(event) => setEditName(event.target.value)} />
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block text-xs text-faint">
                    IP
                    <input className="field mt-1" value={editHost} autoCapitalize="none" onChange={(event) => setEditHost(event.target.value)} />
                  </label>
                  <label className="block text-xs text-faint">
                    Имя диска
                    <input className="field mt-1" value={editDisk} autoCapitalize="none" onChange={(event) => setEditDisk(event.target.value)} />
                  </label>
                  <label className="block text-xs text-faint">
                    Логин
                    <input className="field mt-1" value={editUser} autoCapitalize="none" onChange={(event) => setEditUser(event.target.value)} />
                  </label>
                  <label className="block text-xs text-faint">
                    Порт SSH
                    <input className="field mt-1 tabular-nums" inputMode="numeric" value={editSsh} onChange={(event) => setEditSsh(event.target.value.replace(/[^\d]/g, "").slice(0, 5))} />
                  </label>
                </div>
                <label className="block text-xs text-faint">
                  Домен узла
                  <input className="field mt-1" value={editDomain} autoCapitalize="none" placeholder="disk.vvvion.space" onChange={(event) => setEditDomain(event.target.value)} />
                </label>
                <SecretInput value={editPassword} onChange={setEditPassword} autoComplete="off" maxLength={200} label="Новый пароль" placeholder="Пусто — оставить прежний" />
                <label className="block text-xs text-faint">
                  Порт диска
                  <input className="field mt-1 tabular-nums" inputMode="numeric" value={editPort} onChange={(event) => setEditPort(event.target.value.replace(/[^\d]/g, "").slice(0, 5))} />
                </label>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className="press h-9 rounded-lg bg-accent px-3 text-xs font-medium text-accent-fg disabled:opacity-40">
                    Сохранить
                  </button>
                  <button type="button" className="press h-9 rounded-lg border border-line px-3 text-xs" onClick={() => setEditId(null)}>
                    Отмена
                  </button>
                </div>
                <p className="text-[13px] text-muted">Если меняете адрес, порт или имя диска, после сохранения нажмите «Установить агент» или «Обновить агент».</p>
              </form>
            ) : null}
          </li>;
        })}
      </ul>
      <form
        className="mt-4 space-y-2 rounded-2xl border border-line bg-bg p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!domain.trim() && !withoutDomain) {
            setDomainError(true);
            return;
          }
          setDomainError(false);
          void run(async () => {
            const next = await saveMegaNode({
              data: {
                name,
                host,
                domain,
                withoutDomain,
                sshUser,
                sshPort: Number(sshPort),
                password,
                diskName,
                agentPort: Number(agentPort),
              },
            });
            setName("");
            setHost("");
            setDomain("");
            setWithoutDomain(false);
            setPassword("");
            setDiskName("");
            return next;
          }, "Сервер записан");
        }}
      >
        <h4 className="text-sm font-medium">Новый сервер</h4>
        <label className="block text-xs text-faint">
          Название
          <input className="field mt-1" value={name} maxLength={40} placeholder="Франкфурт" onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block text-xs text-faint">
            IP
            <input className="field mt-1" value={host} autoCapitalize="none" placeholder="203.0.113.10" onChange={(event) => setHost(event.target.value)} />
          </label>
          <label className="block text-xs text-faint">
            Имя диска
            <input className="field mt-1" value={diskName} autoCapitalize="none" placeholder="disk-1" onChange={(event) => setDiskName(event.target.value)} />
          </label>
          <label className="block text-xs text-faint">
            Логин
            <input className="field mt-1" value={sshUser} autoCapitalize="none" onChange={(event) => setSshUser(event.target.value)} />
          </label>
          <label className="block text-xs text-faint">
            Порт SSH
            <input className="field mt-1 tabular-nums" inputMode="numeric" value={sshPort} onChange={(event) => setSshPort(event.target.value.replace(/[^\d]/g, "").slice(0, 5))} />
          </label>
        </div>
        <label className="block text-xs text-faint">
          Домен узла
          <input className="field mt-1" value={domain} autoCapitalize="none" placeholder="disk.vvvion.space" onChange={(event) => { setDomain(event.target.value); if (event.target.value.trim()) setWithoutDomain(false); setDomainError(false); }} aria-invalid={domainError} aria-describedby={domainError ? "mega-domain-error" : undefined} />
        </label>
        {!domain.trim() ? (
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={withoutDomain} onChange={(event) => { setWithoutDomain(event.target.checked); setDomainError(false); }} />
            Без домена. Файлы будут передаваться через сайт.
          </label>
        ) : null}
        {domainError ? <p id="mega-domain-error" role="alert" className="text-xs text-red-500">{tx({ ru: "Укажите домен или включите передачу файлов через сайт.", en: "Enter a domain or choose to transfer files through the site.", kk: "Доменді енгізіңіз немесе файлдарды сайт арқылы жіберуді таңдаңыз." })}</p> : null}
        <SecretInput value={password} onChange={setPassword} autoComplete="off" maxLength={200} label="Пароль root" placeholder="Пароль сервера" />
        <label className="block text-xs text-faint">
          Порт диска
          <input className="field mt-1 tabular-nums" inputMode="numeric" value={agentPort} onChange={(event) => setAgentPort(event.target.value.replace(/[^\d]/g, "").slice(0, 5))} />
        </label>
        <button type="submit" disabled={busy} className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40">
          Записать
        </button>
      </form>
    </section>
  );
}
