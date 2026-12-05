import { AdminActionDialog } from "./admin-action-dialog";
import { adminDate } from "@/lib/admin-date";
import { ConnectInstaller } from "./connect-installer";
import { ConnectRouteButton } from "./connect-route";
import { useEffect, useRef, useState } from "react";
import { useLang, useTx } from "@/lib/lang";
import { toast } from "sonner";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import {
  findVpnUser,
  getVpnDesk,
  grantVpn,
  grantVpnDays,
  grantVpnTrial,
  removeVpnNode,
  renameVpnNode,
  resetVpnQuota,
  revokeVpnKeys,
  saveVpnNode,
  saveVpnPlan,
  saveVpnTraffic,
  saveVpnThreshold,
  setVpnBlocked,
  setVpnMaintenance,
  setVpnNodeEnabled,
  setVpnSharedCut,
  type VpnDesk,
  type VpnPerson,
} from "@/lib/social/vpn";

function gb(bytes: number) {
  return String(Math.max(1, Math.round(bytes / (1024 * 1024 * 1024))));
}

export function VpnDeskCard() {
  const tx = useTx();
  const t = (ru: string, en: string, kk: string) => tx({ ru, en, kk });
  const [deskError, setDeskError] = useState(false);
  const [deskRetry, setDeskRetry] = useState(0);
  const locked = useRef(false);
  const [confirmation, setConfirmation] = useState<PersonConfirmation | null>(null);
  const [desk, setDesk] = useState<VpnDesk | null>(null);
  const [name, setName] = useState("");
  const [uri, setUri] = useState("");
  const [traffic, setTraffic] = useState("100");
  const [grantEmail, setGrantEmail] = useState("");
  const [searchEmail, setSearchEmail] = useState("");
  const [findError, setFindError] = useState("");
  const [days, setDays] = useState("30");
  const [person, setPerson] = useState<VpnPerson | null>(null);
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [host, setHost] = useState("");
  const [protocol, setProtocol] = useState("");
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState("");
  const [editName, setEditName] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editCountry, setEditCountry] = useState("");

  useEffect(() => {
    let live = true;
    void getVpnDesk()
      .then((next) => {
        if (!live) return;
        setDesk(next);
        setTraffic(gb(next.trafficBytes));
      })
      .catch(() => {
        if (live) setDeskError(true);
      });
    return () => { live = false; };
  }, [deskRetry]);

  async function run(task: () => Promise<VpnDesk>, ok: string) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const next = await task();
      setDesk(next);
      setTraffic(gb(next.trafficBytes));
      toast(ok);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не получилось");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function searchPerson() {
    if (locked.current || !searchEmail.trim()) return;
    locked.current = true;
    setBusy(true);
    setPerson(null);
    setFindError("");
    try {
      setPerson(await findVpnUser({ data: { email: searchEmail } }));
    } catch (error) {
      setFindError(error instanceof Error ? error.message : t("Не удалось найти участника", "Member lookup failed", "Қатысушыны іздеу сәтсіз аяқталды"));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function updatePerson(task: () => Promise<VpnPerson>, ok: string) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const updated = await task();
      setPerson((current) => current?.userId === updated.userId ? updated : current);
      toast(ok);
      try {
        setDesk(await getVpnDesk());
      } catch {
        toast.warning(t("Изменение сохранено, но список не обновился", "Change saved, but the list did not refresh", "Өзгеріс сақталды, бірақ тізім жаңармады"));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Не получилось", "Could not save", "Сақталмады"));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function restoreAccessNotice() {
    return t("Это восстановит доступ, если он был приостановлен.",
      "This restores access if it was paused.", "Тоқтатылған қолжетімділік қалпына келеді.");
  }

  return (
    <section className="mt-6">
      <h3 className="text-sm font-medium">VVVion Connect</h3>
      <p className="mt-1 text-[13px] text-muted">Серверы, подписки и защищённое подключение.</p>
      <ConnectInstaller onDesk={setDesk}/>
      {desk ? (
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Stat label="Действует" value={String(desk.activeLinks)} />
          <Stat label="Выдано ссылок" value={String(desk.totalLinks)} />
          <Stat label="Запросов за сутки" value={String(desk.pullsDay)} />
        </div>
      ) : deskError ? (
        <SectionUnavailable retry={() => { setDeskError(false); setDeskRetry((n) => n + 1); }} />
      ) : (
        <PageLoader compact />
      )}
      {desk ? (
        <VpnPlanEditor desk={desk} busy={busy} save={(task) => run(task, "Сохранено")} updatePerson={updatePerson} confirmPerson={setConfirmation} />
      ) : null}
      <div className="mt-3 flex items-end gap-2">
        <label className="block min-w-0 flex-1 text-xs text-faint">
          Трафик в программе, ГБ
          <input
            className="field mt-1 tabular-nums"
            inputMode="numeric"
            value={traffic}
            onChange={(event) => setTraffic(event.target.value.replace(/[^\d]/g, "").slice(0, 5))}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          className="press h-11 shrink-0 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
          onClick={() =>
            void run(() => saveVpnTraffic({ data: { gb: Number(traffic) } }), "Трафик сохранён")
          }
        >
          Сохранить
        </button>
      </div>
      {desk ? (
        <p className="mt-4 text-xs text-muted">
          Активных подписок, которых коснётся изменение узлов:{" "}
          <strong className="tabular-nums">{desk.nodeUpdateSubscriptions}</strong>.
          В приложениях список обновится при следующем обновлении подписки.
        </p>
      ) : null}
      {desk && !desk.nodes.length ? (
        <p className="mt-3 text-sm text-muted">{t("Серверов Connect пока нет.", "No Connect servers yet.", "Connect серверлері әлі жоқ.")}</p>
      ) : null}
      <ul className="mt-3 space-y-2">
        {(desk?.nodes ?? []).map((node) => (
          <li key={node.id} className="rounded-2xl border border-line bg-bg px-3 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm">{node.name}</p>
                <p className="mt-1 truncate text-xs text-faint">
                  {[node.city, node.country].filter(Boolean).join(", ") ||
                    node.host ||
                    "без адреса"}
                </p>
                <p className="mt-1 text-xs text-faint">
                  {node.protocol || "протокол не указан"}
                  {" · "}
                  {node.agentEnrolled
                    ? node.reach === "up"
                      ? "агент на связи"
                      : node.reach === "down"
                        ? "агент молчит"
                        : "агент без отчёта"
                    : "агент не записал конфиг"}
                  {node.sharedCut ? " · общий ключ снят" : " · общий ключ ещё в конфиге"}
                  {node.clientCount == null ? "" : ` · клиентов ${node.clientCount}`}
                  {node.pingMs == null ? "" : ` · ${node.pingMs} мс`}
                  {node.maintenance ? " · обслуживание" : ""}
                  {node.loadNote ? ` · ${node.loadNote}` : ""}
                </p>
                {node.lastError ? (
                  <p className="mt-1 text-xs text-danger">{node.lastError}</p>
                ) : null}
              </div>
              <span className="shrink-0 text-xs text-muted">
                {node.enabled ? "В списке" : "Скрыт"}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busy}
                className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                onClick={() => {
                  setEditId(editId === node.id ? "" : node.id);
                  setEditName(node.name);
                  setEditCity(node.city);
                  setEditCountry(node.country);
                }}
              >
                Название
              </button>
              <ConnectRouteButton node={node} disabled={busy} onDesk={setDesk} />
              <button
                type="button"
                disabled={busy}
                className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                onClick={() =>
                  void run(
                    () =>
                      setVpnMaintenance({ data: { id: node.id, maintenance: !node.maintenance } }),
                    node.maintenance ? "Обслуживание снято" : "Сервер на обслуживании",
                  )
                }
              >
                {node.maintenance ? "Вернуть" : "Обслуживание"}
              </button>
              <button
                type="button"
                disabled={busy}
                className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                onClick={() =>
                  void run(
                    () => setVpnSharedCut({ data: { id: node.id, cut: !node.sharedCut } }),
                    node.sharedCut
                      ? "Общий ключ снова можно оставить"
                      : "Общий ключ будет снят при следующей сверке",
                  )
                }
              >
                {node.sharedCut ? "Вернуть общий" : "Снять общий ключ"}
              </button>
              <button
                type="button"
                disabled={busy}
                className="press h-9 rounded-lg border border-line px-2 text-xs disabled:opacity-40"
                onClick={() =>
                  void run(
                    () => setVpnNodeEnabled({ data: { id: node.id, enabled: !node.enabled } }),
                    node.enabled ? "Локация скрыта" : "Локация в списке",
                  )
                }
              >
                {node.enabled ? "Скрыть" : "Показать"}
              </button>
              <button
                type="button"
                disabled={busy}
                className="press h-9 rounded-lg border border-line px-2 text-xs text-danger disabled:opacity-40"
                onClick={() => {
                  if (
                    !window.confirm(
                      `Убрать «${node.name}»? Ссылки пользователей обновятся без этой локации.`,
                    )
                  )
                    return;
                  void run(() => removeVpnNode({ data: node.id }), "Сервер убран");
                }}
              >
                Удалить
              </button>
            </div>
            {editId === node.id ? (
              <form
                className="mt-2 space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const next = await renameVpnNode({
                      data: { id: node.id, name: editName, city: editCity, country: editCountry },
                    });
                    setEditId("");
                    return next;
                  }, "Название обновлено. В подписке и в списке оно сменится само");
                }}
              >
                <input
                  className="field"
                  value={editName}
                  maxLength={32}
                  aria-label="Название сервера"
                  onChange={(event) => setEditName(event.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className="field"
                    value={editCountry}
                    maxLength={40}
                    placeholder="Страна"
                    onChange={(event) => setEditCountry(event.target.value)}
                  />
                  <input
                    className="field"
                    value={editCity}
                    maxLength={40}
                    placeholder="Город"
                    onChange={(event) => setEditCity(event.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="press h-9 rounded-lg bg-accent px-3 text-xs font-medium text-accent-fg disabled:opacity-40"
                >
                  Сохранить название
                </button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
      <form
        className="mt-3 space-y-2 rounded-2xl border border-line bg-bg p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const next = await saveVpnNode({ data: { name, uri, country, city, host, protocol } });
            setName("");
            setUri("");
            setCountry("");
            setCity("");
            setHost("");
            return next;
          }, "Сервер сохранён");
        }}
      >
        <p className="text-sm font-medium">Новый сервер</p>
        <input
          className="field"
          value={name}
          maxLength={32}
          placeholder="Название, как в программе"
          onChange={(event) => setName(event.target.value)}
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            className="field"
            value={country}
            maxLength={40}
            placeholder="Страна"
            onChange={(event) => setCountry(event.target.value)}
          />
          <input
            className="field"
            value={city}
            maxLength={40}
            placeholder="Город"
            onChange={(event) => setCity(event.target.value)}
          />
        </div>
        <input
          className="field"
          value={host}
          maxLength={120}
          placeholder="IP или домен"
          onChange={(event) => setHost(event.target.value)}
        />
        <input
          className="field"
          value={protocol}
          maxLength={8}
          placeholder="vless или hy2"
          onChange={(event) => setProtocol(event.target.value)}
        />
        <textarea
          className="field min-h-20 font-mono text-xs"
          value={uri}
          placeholder="vless:// или hy2://"
          onChange={(event) => setUri(event.target.value)}
        />
        <button
          type="submit"
          disabled={busy}
          className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40"
        >
          Добавить
        </button>
      </form>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const email = grantEmail.trim();
          if (locked.current || !email) return;
          setConfirmation({
            title: t("Выдать 30 дней Connect?", "Grant 30 days of Connect?", "Connect қызметін 30 күнге беру керек пе?"),
            email,
            detail: restoreAccessNotice(),
            action: () => void run(async () => {
              const next = await grantVpn({ data: { email } });
              setGrantEmail("");
              setPerson((current) => current?.email.toLowerCase() === email.toLowerCase() ? null : current);
              return next;
            }, t("Подписка выдана на 30 дней", "30 days granted", "30 күн берілді")),
          });
        }}
      >
        <label className="block min-w-0 flex-1 text-xs text-faint">
          {t("Быстрая выдача подписки", "Quick subscription grant", "Жазылымды жылдам беру")}
          <input className="field mt-1" type="email" value={grantEmail} required disabled={busy}
            placeholder={t("Почта получателя", "Recipient email", "Алушының поштасы")}
            onChange={(event) => setGrantEmail(event.target.value)} />
        </label>
        <button type="submit" disabled={busy || !grantEmail.trim()}
          className="press h-11 shrink-0 rounded-xl border border-line px-3 text-sm disabled:opacity-40">
          {t("30 дней", "30 days", "30 күн")}
        </button>
      </form>
      <section className="mt-3 space-y-3 rounded-2xl border border-line bg-bg p-3">
        <h4 className="text-sm font-medium">{t("Участник Connect", "Connect member", "Connect қатысушысы")}</h4>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void searchPerson(); }}>
          <label className="min-w-0 flex-1 text-xs text-faint">
            {t("Поиск по почте", "Find by email", "Пошта бойынша іздеу")}
            <input className="field mt-1" type="email" value={searchEmail} required disabled={busy}
              onChange={(event) => {
                setSearchEmail(event.target.value);
                setPerson(null);
                setFindError("");
              }} />
          </label>
          <button type="submit" disabled={busy || !searchEmail.trim()}
            className="press h-11 rounded-xl border border-line px-3 text-sm disabled:opacity-40">
            {t("Найти", "Find", "Табу")}
          </button>
        </form>
        {findError ? <p role="alert" className="text-sm text-muted">{findError}</p> : null}
        {person ? (
          <div className="space-y-2 rounded-xl border border-line bg-elev p-3 text-sm" aria-busy={busy}>
            <p className="break-all font-medium">{t("Выбран:", "Selected:", "Таңдалды:")} {person.email}</p>
            <p className="text-xs text-muted">
              {person.blocked ? t("Доступ приостановлен", "Access paused", "Қолжетімділік тоқтатылды")
                : person.active ? t("Подписка действует", "Subscription active", "Жазылым белсенді")
                : person.hasPass ? t("Подписка не действует", "Subscription inactive", "Жазылым белсенді емес")
                : t("Нет подписки", "No subscription", "Жазылым жоқ")}
              {person.hasPass ? ` · ${person.plan}` : ""}
              {" · "}{t("Трафик", "Traffic", "Трафик")}{" "}
              {person.usedBytes == null ? t("нет данных", "no data", "дерек жоқ") : `${(person.usedBytes / 1024 ** 3).toFixed(2)} GB`}
              {" · "}{t("Устройства:", "Devices:", "Құрылғылар:")} {person.devices}
            </p>
            {person.audit.length > 0 ? (
              <ul className="space-y-1">
                {person.audit.map((item, index) => (
                  <li key={`${item.at}-${index}`} className="text-xs text-faint">
                    {item.kind}{item.note ? ` · ${item.note}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-faint">
                {t("Дней (1–365)", "Days (1–365)", "Күн (1–365)")}
                <input className="field mt-1 h-11 w-24" inputMode="numeric" value={days} disabled={busy}
                  onChange={(event) => setDays(event.target.value.replace(/[^\d]/g, "").slice(0, 3))} />
              </label>
              <button type="button" disabled={busy || Number(days) < 1 || Number(days) > 365}
                className={personButton}
                onClick={() => {
                  setConfirmation({
                    title: t(`Добавить ${days} дн. Connect?`, `Add ${days} day(s) of Connect?`, `Connect мерзімін ${days} күнге ұзарту керек пе?`),
                    email: person.email,
                    detail: restoreAccessNotice(),
                    action: () => void updatePerson(() => grantVpnDays({ data: { ...personTarget(person), days: Number(days) } }),
                      t("Срок изменён", "Subscription extended", "Мерзім ұзартылды")),
                  });
                }}>
                {t("Добавить дни", "Add days", "Күн қосу")}
              </button>
              <button type="button" disabled={busy} className={personButton}
                onClick={() => {
                  setConfirmation({
                    title: t("Выдать пробные 3 дня Connect?", "Grant a 3-day Connect trial?", "Connect қызметін 3 күнге сынаққа беру керек пе?"),
                    email: person.email,
                    detail: restoreAccessNotice(),
                    action: () => void updatePerson(() => grantVpnTrial({ data: personTarget(person) }),
                      t("Пробные 3 дня выданы", "3-day trial granted", "3 күндік сынақ берілді")),
                  });
                }}>
                {t("Пробные 3 дня", "3-day trial", "3 күндік сынақ")}
              </button>
              <button type="button" disabled={busy || !person.hasPass} className={personButton}
                onClick={() => {
                  const blocked = !person.blocked;
                  const action = blocked ? t("Приостановить Connect", "Pause Connect", "Connect қызметін тоқтату") : t("Возобновить Connect", "Resume Connect", "Connect қызметін жалғастыру");
                  setConfirmation({
                    title: action,
                    email: person.email,
                    danger: blocked,
                    action: () => void updatePerson(() => setVpnBlocked({ data: { ...personTarget(person), blocked } }),
                      blocked ? t("Доступ приостановлен", "Access paused", "Қолжетімділік тоқтатылды") : t("Блок снят", "Access resumed", "Қолжетімділік қалпына келді")),
                  });
                }}>
                {person.blocked ? t("Снять блок", "Resume access", "Бұғатты алу") : t("Приостановить", "Pause access", "Тоқтату")}
              </button>
              <button type="button" disabled={busy} className={personButton}
                onClick={() => {
                  setConfirmation({
                    title: t("Отозвать все ключи?", "Revoke all keys?", "Барлық кілттерді қайтару керек пе?"),
                    email: person.email,
                    danger: true,
                    action: () => void updatePerson(() => revokeVpnKeys({ data: personTarget(person) }),
                      t("Ключи отозваны", "Keys revoked", "Кілттер қайтарылды")),
                  });
                }}>
                {t("Отозвать ключи", "Revoke keys", "Кілттерді қайтару")}
              </button>
              <button type="button" disabled={busy || !person.hasPass} className={personButton}
                onClick={() => {
                  setConfirmation({
                    title: t("Сбросить счётчик квоты?", "Reset quota counter?", "Квота санағышын қалпына келтіру керек пе?"),
                    email: person.email,
                    danger: true,
                    action: () => void updatePerson(() => resetVpnQuota({ data: personTarget(person) }),
                      t("Отчёты трафика сброшены", "Traffic counters reset", "Трафик санағыштары қалпына келді")),
                  });
                }}>
                {t("Сброс квоты", "Reset quota", "Квотаны қалпына келтіру")}
              </button>
            </div>
          </div>
        ) : null}
      </section>
      {confirmation ? (
        <AdminActionDialog title={confirmation.title} danger={confirmation.danger}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => { const { action } = confirmation; setConfirmation(null); action(); }}>
          <p className="font-medium text-fg">{confirmation.email}</p>
          {confirmation.detail ? <p className="mt-2">{confirmation.detail}</p> : null}
        </AdminActionDialog>
      ) : null}
    </section>
  );
}

type PersonConfirmation = { title: string; email: string; detail?: string; danger?: boolean; action: () => void };

const personButton = "press min-h-11 rounded-xl border border-line px-3 text-xs disabled:opacity-40";

function personTarget(person: Pick<VpnPerson, "userId" | "email">) {
  return { email: person.email, userId: person.userId };
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-bg px-2 py-3">
      <p className="font-serif text-2xl tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-faint">{label}</p>
    </div>
  );
}

function VpnPlanEditor({
  updatePerson,
  confirmPerson,
  desk,
  busy,
  save,
}: {
  desk: VpnDesk;
  busy: boolean;
  save: (task: () => Promise<VpnDesk>) => Promise<void>;
  updatePerson: (task: () => Promise<VpnPerson>, ok: string) => Promise<void>;
  confirmPerson: (confirmation: PersonConfirmation) => void;
}) {
  const tx = useTx(),
    t = (ru: string, en: string, kk: string) => tx({ ru, en, kk });
  const lang = useLang();
  const [filter, setFilter] = useState("");
  const audit = desk.audit.filter((a) => a.email.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="mt-4 space-y-3">
      <p className="text-xs text-muted">
        {t(
          "Цена Базового тарифа берётся из общей настройки цены Connect. Его действующая квота сохраняется из прежней настройки трафика.",
          "The Base price comes from the global Connect price setting. Its active quota follows the legacy traffic setting.",
          "Негізгі тариф бағасы жалпы Connect баптауынан алынады. Квотасы бұрынғы трафик баптауына сәйкес.",
        )}
      </p>
      {desk.plans.map((plan) => (
        <form
          key={`${plan.id}-${plan.price}-${plan.days}-${plan.enabled}-${plan.trafficBytes}-${plan.deviceCap}`}
          className="rounded-2xl border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            void save(() =>
              saveVpnPlan({
                data: {
                  id: plan.id,
                  enabled: d.get("enabled") === "on",
                  price: Number(d.get("price")),
                  days: Number(d.get("days")),
                  deviceCap: Number(d.get("cap")),
                  trafficGb: Number(d.get("gb")),
                },
              }),
            );
          }}
        >
          <h4 className="font-medium">{plan.title}</h4>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["price", t("Цена, вуб", "Price, vub", "Бағасы, вуб"), plan.price, 0, 100000],
              ["days", t("Дни", "Days", "Күндер"), plan.days, 1, 365],
              [
                "gb",
                t("Трафик, ГБ", "Traffic, GB", "Трафик, ГБ"),
                plan.trafficBytes / 1024 ** 3,
                1,
                10000,
              ],
              ["cap", t("Устройства", "Devices", "Құрылғылар"), plan.deviceCap, 1, 20],
            ].map(([name, label, value, min, max]) => (
              <label key={String(name)} className="text-xs text-muted">
                {label}
                <input
                  name={String(name)}
                  type="number"
                  inputMode="numeric"
                  min={Number(min)}
                  max={Number(max)}
                  required
                  defaultValue={Number(value)}
                  readOnly={name === "price" && plan.id === "base"}
                  className="field mt-1 w-full min-w-0"
                />
              </label>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input name="enabled" type="checkbox" defaultChecked={plan.enabled} />
              {t("Доступен", "Enabled", "Қолжетімді")}
            </label>
            <button disabled={busy} className="min-h-11 rounded-xl border border-line px-3 text-sm">
              {t("Сохранить", "Save", "Сақтау")}
            </button>
          </div>
        </form>
      ))}
      <form
        className="flex flex-wrap items-end gap-2 rounded-2xl border border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          void save(() => saveVpnThreshold({ data: Number(d.get("threshold")) }));
        }}
      >
        <label className="min-w-0 flex-1 text-sm">
          {t(
            "Порог необычного расхода, ГБ/день",
            "Unusual usage threshold, GB/day",
            "Ерекше шығын шегі, ГБ/күн",
          )}
          <input
            className="field mt-2"
            name="threshold"
            type="number"
            min="1"
            max="10000"
            defaultValue={desk.suspiciousGb}
          />
        </label>
        <button disabled={busy} className="min-h-11 rounded-xl border border-line px-3">
          {t("Сохранить", "Save", "Сақтау")}
        </button>
      </form>
      <details className="rounded-2xl border border-line p-3">
        <summary className="min-h-11 cursor-pointer py-3">
          {t("Расход за 3 дня", "Usage over 3 days", "3 күндегі шығын")}
        </summary>
        {!desk.topUsage.length ? <p className="text-sm text-muted">{t("За последние три дня нет данных о расходе.", "No usage reported in the last three days.", "Соңғы үш күнде шығын туралы дерек жоқ.")}</p> : null}
        <ul className="space-y-3">
          {desk.topUsage.map((u) => (
            <li key={u.userId} className="break-all text-sm">
              <p>
                {u.email} · {(u.bytes / 1024 ** 3).toFixed(2)} GB · {u.devices}{" "}
                {t("устр.", "devices", "құрылғы")} · {u.pulls} {t("запросов", "fetches", "сұрау")}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="min-h-11 rounded-xl border border-line px-3"
                  onClick={() => {
                    confirmPerson({
                      title: t("Приостановить Connect?", "Pause Connect?", "Connect қызметін тоқтату керек пе?"),
                      email: u.email,
                      danger: true,
                      action: () => void updatePerson(() => setVpnBlocked({ data: { ...personTarget(u), blocked: true } }),
                        t("Доступ приостановлен", "Access paused", "Қолжетімділік тоқтатылды")),
                    });
                  }}
                >
                  {t("Приостановить", "Pause", "Тоқтату")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="min-h-11 rounded-xl border border-line px-3"
                  onClick={() => {
                    confirmPerson({
                      title: t("Отозвать все ключи?", "Revoke all keys?", "Барлық кілттерді қайтару керек пе?"),
                      email: u.email,
                      danger: true,
                      action: () => void updatePerson(() => revokeVpnKeys({ data: personTarget(u) }),
                        t("Ключи отозваны", "Keys revoked", "Кілттер қайтарылды")),
                    });
                  }}
                >
                  {t("Отозвать ключи", "Revoke keys", "Кілттерді қайтару")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </details>
      <details className="rounded-2xl border border-line p-3">
        <summary className="min-h-11 cursor-pointer py-3">
          {t("Журнал Connect · последние 50", "Connect log · latest 50", "Connect журналы · соңғы 50")}
        </summary>
        <input
          className="field my-2"
          placeholder={t("Фильтр по почте", "Filter by email", "Пошта бойынша сүзгі")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {!audit.length ? <p className="text-sm text-muted">{filter.trim()
          ? t("Нет записей по этой почте.", "No entries match this email.", "Бұл поштаға сәйкес жазба жоқ.")
          : t("В журнале пока нет записей.", "The log is empty.", "Журналда жазба жоқ.")}</p> : null}
        <ul className="space-y-2 text-xs">
          {audit.map((a, i) => (
              <li key={i} className="break-words">
                {adminDate(a.at, lang, true)} · {a.email} · {a.kind} · {a.note}
              </li>
            ))}
        </ul>
      </details>
      <details className="rounded-2xl border border-line p-3">
        <summary className="min-h-11 cursor-pointer py-3">
          {t("События серверов", "Server events", "Сервер оқиғалары")}
        </summary>
        {!desk.events.length ? <p className="text-sm text-muted">{t("Событий серверов пока нет.", "No server events yet.", "Сервер оқиғалары әлі жоқ.")}</p> : null}
        <ul className="space-y-2 text-xs">
          {desk.events.map((e, i) => (
            <li key={i}>
              {adminDate(e.at, lang, true)} · {e.name} · {e.reach}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
