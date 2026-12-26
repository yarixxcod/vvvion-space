import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AdminActionDialog } from "@/components/yaronetic/admin-action-dialog";
import { adminDate } from "@/lib/admin-date";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { toast } from "sonner";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { labelOf, REPORT_REASONS, sanctionFits, SANCTIONS, TICKET_STATUSES } from "@/lib/social/support-core";
import {
  adminReply,
  claimReport,
  decideReport,
  deleteTemplate,
  dismissReports,
  listActiveSanctions,
  listAppeals,
  listDeskTickets,
  listReports,
  listSupportEvents,
  listTemplates,
  readTicket,
  resolveAppeal,
  saveTemplate,
  setTicket,
  supportOverview,
} from "@/lib/social/support";

const PANES = [
  ["overview", "Обзор"],
  ["tickets", "Обращения"],
  ["reports", "Жалобы"],
  ["queue", "Очередь"],
  ["people", "Санкции"],
  ["journal", "Журнал"],
  ["settings", "Настройки"],
] as const;

const FILTERS = [
  ["new", "Новые"],
  ["open", "В работе"],
  ["high", "Высокий"],
  ["user", "Люди"],
  ["post", "Записи"],
  ["message", "Сообщения"],
  ["mine", "Мои"],
  ["done", "Готово"],
] as const;

const QUEUE_FILTERS = [["free", "Без ответственного"], ["mine", "Мои"], ["assigned", "У других"]] as const;

function useModerationLabels() {
  const tx = useTx();
  return {
    priority: (value: string) => value === "high" ? tx({ ru: "Высокий", en: "High", kk: "Жоғары" })
      : value === "low" ? tx({ ru: "Низкий", en: "Low", kk: "Төмен" }) : tx({ ru: "Обычный", en: "Normal", kk: "Қалыпты" }),
    target: (value: string) => value === "post" ? tx({ ru: "Запись", en: "Post", kk: "Жазба" })
      : value === "message" ? tx({ ru: "Сообщение", en: "Message", kk: "Хабарлама" })
      : tx({ ru: "Участник", en: "Member", kk: "Қатысушы" }),
  };
}

type ConfirmRequest = { title: string; detail: string; action: () => void; danger?: boolean };
const Confirmation = createContext<(request: ConfirmRequest) => void>(() => {});

function LoadFailure({ retry }: { retry: () => void }) {
  return <SectionUnavailable network={false} retry={retry} />;
}

function useListRequest() {
  const serial = useRef(0);
  useEffect(() => () => { serial.current += 1; }, []);
  return useCallback(<T,>(task: Promise<T>, done: (value: T) => void, failed: () => void) => {
    const requestId = ++serial.current;
    void task.then((value) => { if (serial.current === requestId) done(value); })
      .catch(() => { if (serial.current === requestId) failed(); });
  }, []);
}

const STATUS: Record<string, string> = {
  new: "Новое",
  open: "В работе",
  waiting: "Ждёт пользователя",
  solved: "Решено",
  closed: "Закрыто",
  done: "Решено",
  rejected: "Отклонено",
};

const ACTIONS: [string, string][] = [
  ["dismiss", "Отклонить"],
  ["warn", "Предупреждение"],
  ["hide_post", "Скрыть запись"],
  ["delete_post", "Удалить запись"],
  ["limit_posts", "Ограничить публикации"],
  ["suspend", "Ограничить аккаунт"],
  ["ban", "Заблокировать"],
  ["lift", "Снять ограничения"],
];

const EVENTS: Record<string, string> = {
  ticket: "Создано обращение",
  reply: "Ответ",
  note: "Внутренняя заметка",
  "ticket-status": "Статус обращения",
  report: "Жалоба",
  decision: "Решение",
  claim: "Взято в работу",
  appeal: "Апелляция",
  "appeal-decision": "Решение по апелляции",
  template: "Шаблон",
  reopen: "Открыто снова",
  close: "Закрыто",
};

type Pane = (typeof PANES)[number][0];
type Staff = { id: string; name: string };
type Overview = Awaited<ReturnType<typeof supportOverview>>;

function errOf(error: unknown, fallback: Record<ReturnType<typeof readUiLang>, string>) {
  return localizeKnownUiError(error, readUiLang()) ?? txNow(fallback);
}

const PARTS: Record<"desk" | "watch", readonly Pane[]> = { desk: ["overview", "tickets", "settings"], watch: ["reports", "queue", "people", "journal"] };

/** Requests of people on one page, complaints and sanctions with their journal on another. */
export function ModerationDesk({ part, journal }: { part: "desk" | "watch"; journal: ReactNode }) {
  const [pane, setPane] = useState<Pane>(PARTS[part][0]!);
  const [confirmation, setConfirmation] = useState<ConfirmRequest | null>(null);
  return (
    <Confirmation.Provider value={setConfirmation}>
    <div className="mt-4">
      <div className="flex gap-1 overflow-x-auto">
        {PANES.filter(([id]) => PARTS[part].includes(id)).map(([id, label]) => (
          <button key={id} type="button" className={pane === id ? "press h-9 shrink-0 rounded-xl bg-subtle px-3 text-xs" : "press h-9 shrink-0 rounded-xl px-3 text-xs text-muted"} onClick={() => setPane(id)}>
            {label}
          </button>
        ))}
      </div>
      {pane === "overview" ? <OverviewPane /> : null}
      {pane === "tickets" ? <TicketsPane /> : null}
      {pane === "reports" || pane === "queue" ? <ReportsPane key={pane} preset={pane === "queue" ? "free" : "new"} queue={pane === "queue"} /> : null}
      {pane === "people" ? <AppealsPane /> : null}
      {pane === "journal" ? <div>{journal}<EventsPane /></div> : null}
      {pane === "settings" ? <TemplatesPane /> : null}
    </div>
    {confirmation ? <AdminActionDialog title={confirmation.title} danger={confirmation.danger}
      onCancel={() => setConfirmation(null)} onConfirm={() => { setConfirmation(null); confirmation.action(); }}>
      {confirmation.detail}
    </AdminActionDialog> : null}
    </Confirmation.Provider>
  );
}

function OverviewPane() {
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [assignee, setAssignee] = useState("");
  const [row, setRow] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let dead = false;
    setRow(null);
    setError(false);
    void supportOverview({ data: { days, assignee } })
      .then((next) => { if (!dead) setRow(next); })
      .catch(() => { if (!dead) setError(true); });
    return () => { dead = true; };
  }, [days, assignee, rev]);
  const cards: [string, number | string][] = row
    ? [
        ["Новые", row.fresh],
        ["Открытые", row.open],
        ["Ждут ответа", row.waiting],
        ["Просрочены за всё время", row.late],
        ["На людей", row.users],
        ["На записи", row.posts],
        ["На сообщения", row.messages],
        ["Высокий приоритет", row.high],
        ["Первый ответ, ч", row.firstHours ?? "—"],
        ["Решение, ч", row.solveHours ?? "—"],
        ["Решения", row.decisions],
      ]
    : [];
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-1">
        {([1, 7, 30] as const).map((n) => (
          <button key={n} type="button" className={days === n ? "press h-9 rounded-xl bg-subtle px-3 text-xs" : "press h-9 rounded-xl px-3 text-xs text-muted"} onClick={() => setDays(n)}>{n} дн.</button>
        ))}
        <select className="field h-9 w-auto" value={assignee} onChange={(event) => setAssignee(event.target.value)} aria-label="Сотрудник">
          <option value="">Все сотрудники</option>
          {(row?.staff ?? []).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </div>
      {error ? <LoadFailure retry={() => setRev((n) => n + 1)} /> : null}
      {!row && !error ? <PageLoader compact /> : null}
      {row ? (
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {cards.map(([label, value]) => (
            <li key={label} className="rounded-2xl border border-line px-3 py-2">
              <p className="text-xs text-faint">{label}</p>
              <p className="font-serif text-2xl tabular-nums">{value}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TicketsPane() {
  const user = useCurrentUser();
  const { priority } = useModerationLabels();
  const run = useListRequest();
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [rev, setRev] = useState(0);
  const reload = () => setRev((n) => n + 1);
  const [rows, setRows] = useState<{ id: string; subject: string; status: string; priority: string; name: string }[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    setRows(null);
    setFailed(false);
    run(listDeskTickets({ data: { status, q: query, page } }), setRows, () => setFailed(true));
  }, [status, query, page, rev, run]);
  return (
    <div className="mt-3">
      {openId ? <TicketCard key={`${user?.id ?? ""}:${openId}`} staffId={user?.id ?? ""} id={openId} onBack={() => { setOpenId(null); reload(); }} /> : (
        <>
          <div className="flex flex-wrap gap-2">
            <select className="field h-9 w-auto" value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }} aria-label="Статус">
              <option value="">Все статусы</option>
              {TICKET_STATUSES.map((id) => <option key={id} value={id}>{STATUS[id]}</option>)}
            </select>
            <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setPage(0); setQuery(q); reload(); }}>
              <input className="field h-9" placeholder="Поиск по теме" value={q} onChange={(event) => setQ(event.target.value)} />
              <button type="submit" className="press h-9 rounded-xl border border-line px-3 text-xs">Найти</button>
            </form>
          </div>
          {failed ? <LoadFailure retry={reload} /> : rows === null ? <PageLoader compact /> : rows.length === 0 ? <p className="mt-3 text-sm text-muted">Обращений нет.</p> : (
            <ul className="mt-3 space-y-2">
              {rows.map((row) => (
                <li key={row.id}>
                  <button type="button" className="press w-full rounded-2xl border border-line px-3 py-2 text-left" onClick={() => setOpenId(row.id)}>
                    <span className="block text-sm font-medium">{row.subject}</span>
                    <span className="text-xs text-faint">{row.name} · {STATUS[row.status] ?? row.status} · {priority(row.priority)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Pager page={page} full={rows?.length === 20} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function loadTicketDraft(key: string): { text: string; internal: boolean } {
  if (!key || typeof window === "undefined") return { text: "", internal: false };
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (saved && typeof saved === "object" && "text" in saved && typeof saved.text === "string") {
      return { text: saved.text.slice(0, 4000), internal: "internal" in saved && saved.internal === true };
    }
  } catch { /* draft storage is optional */ }
  return { text: "", internal: false };
}

function TicketCard({ id, staffId, onBack }: { id: string; staffId: string; onBack: () => void }) {
  const confirm = useContext(Confirmation);
  const [view, setView] = useState<Awaited<ReturnType<typeof readTicket>> | null>(null);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [templates, setTemplates] = useState<{ id: string; title: string; body: string }[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [staffFailed, setStaffFailed] = useState(false);
  const [templatesFailed, setTemplatesFailed] = useState(false);
  const draftKey = staffId ? `vvvion:support-draft:${staffId}:${id}` : "";
  const [{ text, internal }, setDraft] = useState(() => loadTicketDraft(draftKey));
  function draft(next: { text: string; internal: boolean }) {
    setDraft(next);
    if (!draftKey) return;
    try {
      if (next.text) sessionStorage.setItem(draftKey, JSON.stringify(next));
      else sessionStorage.removeItem(draftKey);
    } catch { /* keep draft in memory until navigation */ }
  }
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!text.trim()) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [text]);
  useEffect(() => {
    let dead = false;
    setFailed(false);
    setStaffFailed(false);
    setTemplatesFailed(false);
    void readTicket({ data: id }).then((next) => { if (!dead) setView(next); }).catch(() => { if (!dead) setFailed(true); });
    void supportOverview({ data: { days: 7, assignee: "" } }).then((row) => { if (!dead) setStaff(row.staff); }).catch(() => { if (!dead) setStaffFailed(true); });
    void listTemplates().then((rows) => { if (!dead) setTemplates(rows); }).catch(() => { if (!dead) setTemplatesFailed(true); });
    return () => { dead = true; };
  }, [id, rev]);
  const back = <button type="button" className="press text-sm text-muted" onClick={onBack}>Назад</button>;
  if (!view) return <>{back}{failed ? <LoadFailure retry={() => setRev((n) => n + 1)} /> : <PageLoader compact />}</>;
  const ticket = view.ticket;
  function change(next: { status?: string; priority?: string; assigneeId?: string | null }) {
    setBusy(true);
    setSaved("");
    void setTicket({ data: { id, ...next } }).then(() => {
      setView((current) => current && { ...current, ticket: { ...current.ticket,
        status: next.status ?? current.ticket.status,
        priority: next.priority ?? current.ticket.priority,
        assignee_id: next.assigneeId === undefined ? current.ticket.assignee_id : next.assigneeId } });
      setSaved("Сохранено");
      setRev((n) => n + 1);
    }).catch((error: unknown) => toast.error(errOf(error, { ru: "Не сохранилось", en: "Could not save", kk: "Сақтау мүмкін болмады" }))).finally(() => setBusy(false));
  }
  return (
    <div>
      {back}
      <h4 className="mt-2 font-serif text-xl">{ticket.subject}</h4>
      <p className="text-xs text-faint">{STATUS[ticket.status] ?? ticket.status}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2" aria-busy={busy}>
        <select className="field h-9 w-auto" disabled={busy} value={ticket.status} aria-label="Статус" onChange={(event) => {
          const status = event.target.value;
          if (status === "closed" || status === "solved") confirm({ title: `Статус: «${STATUS[status]}»?`, detail: `Обращение: «${ticket.subject}».`, action: () => change({ status }) });
          else change({ status });
        }}>
          {TICKET_STATUSES.map((item) => <option key={item} value={item}>{STATUS[item]}</option>)}
        </select>
        <select className="field h-9 w-auto" disabled={busy} value={ticket.priority} aria-label="Приоритет" onChange={(event) => change({ priority: event.target.value })}>
          <option value="low">Низкий</option>
          <option value="normal">Обычный</option>
          <option value="high">Высокий</option>
        </select>
        <select className="field h-9 w-auto" disabled={busy || !staff} value={ticket.assignee_id ?? ""} aria-label="Ответственный" onChange={(event) => change({ assigneeId: event.target.value || null })}>
          <option value="">Не назначен</option>
          {ticket.assignee_id && !staff?.some((person) => person.id === ticket.assignee_id) ? <option value={ticket.assignee_id}>Текущий ответственный</option> : null}
          {staff?.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
        <span className="text-xs text-muted" role="status">{busy ? "Сохраняем…" : saved}</span>
      </div>
      {failed || staffFailed || templatesFailed ? <button type="button" className="press mt-2 h-9 rounded-xl border border-line px-3 text-xs" onClick={() => setRev((n) => n + 1)}>Повторить загрузку данных</button> : null}
      <ul className="mt-3 space-y-2">
        {view.messages.map((message) => (
          <li key={message.id} className={message.internal ? "rounded-2xl border border-dashed border-line px-3 py-2 text-sm" : "rounded-2xl border border-line px-3 py-2 text-sm whitespace-pre-wrap"}>
            {message.internal ? <p className="mb-1 text-xs text-faint">Только сотрудники</p> : null}
            {message.body}
            {view.files.filter((file) => file.message_id === message.id).map((file) => (
              <img key={file.id} alt="" className="mt-2 max-h-48 rounded-xl" src={`data:${file.mime};base64,${file.data}`} />
            ))}
          </li>
        ))}
      </ul>
      <form className="mt-3" onSubmit={(event) => {
        event.preventDefault();
        if (busy || !text.trim()) return;
        setBusy(true);
        void adminReply({ data: { id, body: text, internal } })
          .then(() => { draft({ text: "", internal }); toast(internal ? "Заметка сохранена" : "Ответ отправлен"); setRev((n) => n + 1); })
          .catch((error: unknown) => toast.error(errOf(error, { ru: "Не отправилось", en: "Could not send", kk: "Жіберу мүмкін болмады" }))).finally(() => setBusy(false));
      }}>
        <select className="field h-9" disabled={busy || !templates} aria-label="Шаблон" value="" onChange={(event) => { const found = templates?.find((item) => item.id === event.target.value); if (found) draft({ text: found.body, internal }); }}>
          <option value="">Шаблон</option>
          {templates?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <textarea className="field mt-2 min-h-20" disabled={busy} maxLength={4000} value={text} onChange={(event) => draft({ text: event.target.value, internal })} placeholder={internal ? "Внутренняя заметка" : "Ответ"} />
        <label className="mt-2 flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" disabled={busy} checked={internal} onChange={(event) => draft({ text, internal: event.target.checked })} />
          Внутренняя заметка, пользователь её не увидит
        </label>
        <button type="submit" disabled={busy || !text.trim()} className="press mt-2 h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40">{internal ? "Сохранить заметку" : "Отправить ответ"}</button>
      </form>
    </div>
  );
}

type DeskReport = Awaited<ReturnType<typeof listReports>>[number];

function ReportsPane({ preset, queue }: { preset: string; queue: boolean }) {
  const confirm = useContext(Confirmation);
  const labels = useModerationLabels();
  const run = useListRequest();
  const [filter, setFilter] = useState(preset);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [rev, setRev] = useState(0);
  const reload = () => setRev((n) => n + 1);
  const [rows, setRows] = useState<DeskReport[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    setRows(null);
    setFailed(false);
    setPicked([]);
    run(listReports({ data: { filter, q: query, page } }), setRows, () => setFailed(true));
  }, [filter, query, page, rev, run]);
  return (
    <div className="mt-3">
      <p className="text-xs text-faint">{queue ? "Рабочая очередь: сначала срочные, затем самые старые. Чужую жалобу нельзя перехватить." : "Жалобы с серверным снимком, без всей переписки."}</p>
      <div className="mt-2 flex gap-1 overflow-x-auto">
        {(queue ? QUEUE_FILTERS : FILTERS).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? "press h-8 shrink-0 rounded-xl bg-subtle px-2 text-xs" : "press h-8 shrink-0 rounded-xl px-2 text-xs text-muted"} onClick={() => { setFilter(id); setPage(0); setActive(null); }}>{label}</button>
        ))}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={(event) => { event.preventDefault(); setPage(0); setQuery(q); reload(); }}>
        <input className="field h-9" placeholder="Поиск" value={q} onChange={(event) => setQ(event.target.value)} />
        <button type="submit" className="press h-9 rounded-xl border border-line px-3 text-xs">Найти</button>
      </form>
      {picked.length ? (
        <button type="button" disabled={bulkBusy} className="press mt-2 h-9 rounded-xl border border-line px-3 text-xs disabled:opacity-40" onClick={() => {
          const selection = [...picked];
          confirm({ title: `Отклонить жалобы (${selection.length})?`, detail: "Выбранные жалобы уйдут из рабочей очереди и останутся в истории.", action: () => {
            setBulkBusy(true);
            void dismissReports({ data: selection })
              .then((res) => { toast(res.n === selection.length ? `Отклонено: ${res.n}` : `Отклонено: ${res.n} из ${selection.length}. Остальные уже заняты или закрыты.`); reload(); })
              .catch((error: unknown) => toast.error(errOf(error, { ru: "Не отклонилось", en: "Could not dismiss the reports", kk: "Шағымдарды қабылдамау мүмкін болмады" }))).finally(() => setBulkBusy(false));
          } });
        }}>Отклонить выбранные ({picked.length})</button>
      ) : null}
      {failed ? <LoadFailure retry={reload} /> : rows === null ? <PageLoader compact /> : rows.length === 0 ? <p className="mt-3 text-sm text-muted">{filter === "free" && !q ? "Свободных жалоб нет." : "В этом фильтре пусто."}</p> : (
        <ul className="mt-3 space-y-2">
          {rows.map((row) => {
            const open = row.status === "new" || row.status === "open";
            const actionable = open && (!row.assignee || row.assigned_to_me);
            return (
              <li key={row.id} className="rounded-2xl border border-line px-3 py-2 text-sm">
                <div className="flex items-start gap-2">
                  {actionable ? (
                    <input type="checkbox" aria-label={`Выбрать жалобу: ${labelOf(REPORT_REASONS, row.reason)}`} className="mt-1" disabled={bulkBusy} checked={picked.includes(row.id)} onChange={(event) => setPicked((cur) => event.target.checked ? [...cur, row.id].slice(0, 20) : cur.filter((id) => id !== row.id))} />
                  ) : <span className="w-4" />}
                  <button type="button" aria-expanded={row.id === active} className="min-w-0 flex-1 text-left" onClick={() => setActive(row.id === active ? null : row.id)}>
                    <span className="block font-medium">{labelOf(REPORT_REASONS, row.reason)} · {labels.target(row.target_type)}</span>
                    <span className="block text-xs text-faint">{row.author} · {STATUS[row.status] ?? row.status} · {labels.priority(row.priority)}</span>
                    {open ? <span className="block text-xs text-muted">{row.assigned_to_me ? "В работе у вас" : row.assignee ? `Ответственный: ${row.assignee}` : "Без ответственного"}</span> : null}
                    <span className="mt-1 block break-words text-muted">{row.snapshot || "Снимка нет"}</span>
                  </button>
                </div>
                {row.id === active && actionable ? <Decision row={row} onDone={() => { setActive(null); reload(); }} /> : null}
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} full={rows?.length === 20} onPage={setPage} />
    </div>
  );
}

function Decision({ row, onDone }: { row: DeskReport; onDone: () => void }) {
  const confirm = useContext(Confirmation);
  const { target } = useModerationLabels();
  const [action, setAction] = useState("dismiss");
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const needsDays = action === "limit_posts" || action === "suspend";
  const targetPerson = [row.target_name, row.target_email].filter(Boolean).join(" · ") || "Автор не найден";
  const detail = `${target(row.target_type)}: ${targetPerson}${row.target_type !== "user" && row.snapshot ? ` · «${row.snapshot.slice(0, 100)}»` : ""}`;
  return (
    <form className="mt-2 border-t border-line pt-2" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault();
      if (busy || !sanctionFits(action, row.target_type) || reason.trim().length < 3) return;
      const actionLabel = labelOf(ACTIONS, action);
      confirm({ title: `${actionLabel}?`, detail: `${detail}${needsDays ? ` · Срок: ${days} дн.` : ""}`, danger: action !== "dismiss", action: () => {
        setBusy(true);
        void decideReport({ data: { id: row.id, action, reason, days } })
          .then(() => { toast("Решение сохранено"); onDone(); })
          .catch((error: unknown) => toast.error(errOf(error, { ru: "Решение не сохранилось", en: "Could not save the decision", kk: "Шешімді сақтау мүмкін болмады" }))).finally(() => setBusy(false));
      } });
    }}>
      <div className="flex flex-wrap gap-2">
        {!row.assigned_to_me ? <button type="button" disabled={busy} className="press h-8 rounded-xl border border-line px-2 text-xs disabled:opacity-40" onClick={() => confirm({
          title: "Взять жалобу себе?", detail, action: () => {
            setBusy(true);
            void claimReport({ data: row.id }).then(() => { toast("Жалоба у вас"); onDone(); })
              .catch((error: unknown) => toast.error(errOf(error, { ru: "Не взялось", en: "Could not claim the report", kk: "Шағымды өзіңізге алу мүмкін болмады" }))).finally(() => setBusy(false));
          },
        })}>Взять себе</button> : null}
        <select className="field h-8 w-auto" disabled={busy} aria-label="Мера модерации" value={action} onChange={(event) => setAction(event.target.value)}>
          {ACTIONS.filter(([key]) => SANCTIONS.includes(key as (typeof SANCTIONS)[number]) && sanctionFits(key, row.target_type)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        {needsDays ? <input className="field h-8 w-20" disabled={busy} type="number" min={1} max={30} value={days} onChange={(event) => setDays(Number(event.target.value))} aria-label="Дней" /> : null}
      </div>
      <textarea className="field mt-2 min-h-16" disabled={busy} placeholder="Причина решения" value={reason} onChange={(event) => setReason(event.target.value)} />
      <button type="submit" disabled={busy || reason.trim().length < 3} className="press mt-2 h-9 rounded-xl bg-accent px-3 text-xs font-medium text-accent-fg disabled:opacity-40">Проверить решение</button>
    </form>
  );
}

function AppealsPane() {
  const confirm = useContext(Confirmation);
  const lang = useLang();
  const run = useListRequest();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listAppeals>> | null>(null);
  const [limits, setLimits] = useState<Awaited<ReturnType<typeof listActiveSanctions>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setRows(null);
    setLimits(null);
    setFailed(false);
    run(Promise.all([listAppeals(), listActiveSanctions()]), ([appeals, active]) => { setRows(appeals); setLimits(active); }, () => setFailed(true));
  }, [run]);
  useEffect(load, [load]);
  function resolve(row: NonNullable<typeof rows>[number], lift: boolean) {
    confirm({ title: lift ? "Снять ограничение по апелляции?" : "Оставить решение в силе?",
      detail: `${row.name} · ${labelOf(ACTIONS, row.kind)}. Другие ограничения останутся без изменений.`, action: () => {
        setBusy(true);
        void resolveAppeal({ data: { id: row.id, lift } }).then(() => { toast(lift ? "Ограничение снято" : "Решение сохранено"); load(); })
          .catch((error: unknown) => toast.error(errOf(error, { ru: "Не сохранилось", en: "Could not save", kk: "Сақтау мүмкін болмады" }))).finally(() => setBusy(false));
      } });
  }
  if (failed) return <LoadFailure retry={load} />;
  if (!rows || !limits) return <PageLoader compact />;
  return (
    <div className="mt-3 space-y-5">
      <section>
        <h4 className="font-serif text-xl">Действующие ограничения</h4>
        {limits.length ? <ul className="mt-2 space-y-2">{limits.map((row) => (
          <li key={row.id} className="rounded-2xl border border-line px-3 py-2 text-sm">
            <p className="font-medium">{row.name} · {row.email}</p>
            {row.banned ? <p className="text-danger">Аккаунт заблокирован</p> : null}
            {row.posts_until ? <p className="text-muted">Публикации ограничены до {adminDate(row.posts_until, lang, true)}</p> : null}
            {row.suspended_until ? <p className="text-muted">Аккаунт ограничен до {adminDate(row.suspended_until, lang, true)}</p> : null}
          </li>
        ))}</ul> : <p className="mt-2 text-sm text-muted">Действующих ограничений нет.</p>}
        {limits.length === 100 ? <p className="mt-2 text-xs text-muted">Показано до 100 участников.</p> : null}
      </section>
      <section>
        <h4 className="font-serif text-xl">Апелляции</h4>
        {rows.length ? <ul className="mt-2 space-y-2">{rows.map((row) => (
          <li key={row.id} className="rounded-2xl border border-line px-3 py-2 text-sm">
            <p className="font-medium">{row.name}</p>
            <p className="text-muted">{row.body}</p>
            <p className="text-xs text-faint">{labelOf(ACTIONS, row.kind)}</p>
            {!row.can_lift ? <p className="mt-1 text-xs text-muted">Это решение не содержит действующего ограничения, которое можно снять здесь.</p> : null}
            <div className="mt-2 flex gap-2">
              {row.can_lift ? <button type="button" disabled={busy} className="press h-9 rounded-xl bg-accent px-3 text-xs text-accent-fg disabled:opacity-40" onClick={() => resolve(row, true)}>Снять</button> : null}
              <button type="button" disabled={busy} className="press h-9 rounded-xl border border-line px-3 text-xs disabled:opacity-40" onClick={() => resolve(row, false)}>Оставить в силе</button>
            </div>
          </li>
        ))}</ul> : <p className="mt-2 text-sm text-muted">Новых апелляций нет.</p>}
      </section>
    </div>
  );
}

function EventsPane() {
  const lang = useLang();
  const [failed, setFailed] = useState(false);
  const [rev, setRev] = useState(0);
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listSupportEvents>> | null>(null);
  useEffect(() => {
    let dead = false;
    setRows(null);
    setFailed(false);
    void listSupportEvents({ data: { days } }).then((next) => { if (!dead) setRows(next); }).catch(() => { if (!dead) setFailed(true); });
    return () => { dead = true; };
  }, [days, rev]);
  return (
    <div className="mt-6">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-serif text-xl">События поддержки</h4>
        <div className="flex gap-1">
          {([1, 7, 30] as const).map((n) => (
            <button key={n} type="button" className={days === n ? "press h-8 rounded-xl bg-subtle px-2 text-xs" : "press h-8 rounded-xl px-2 text-xs text-muted"} onClick={() => setDays(n)}>{n} дн.</button>
          ))}
        </div>
      </div>
      {failed ? <LoadFailure retry={() => setRev((n) => n + 1)} /> : rows === null ? <PageLoader compact /> : rows.length === 0 ? <p className="mt-2 text-sm text-muted">Событий нет. Журнал попыток чата выше не затронут.</p> : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead><tr className="text-xs text-muted"><th className="px-2 py-1 font-medium">Кто</th><th className="px-2 py-1 font-medium">Событие</th><th className="px-2 py-1 font-medium">Когда</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-2 py-1 align-top">{row.actor}</td>
                  <td className="px-2 py-1 align-top">{EVENTS[row.kind] ?? row.kind}{row.note ? ` · ${row.note}` : ""}</td>
                  <td className="px-2 py-1 align-top text-xs text-faint whitespace-nowrap">{adminDate(row.created_at, lang, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TemplatesPane() {
  const confirm = useContext(Confirmation);
  const run = useListRequest();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listTemplates>> | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [id, setId] = useState("");
  const load = useCallback(() => {
    setRows(null);
    setFailed(false);
    run(listTemplates(), setRows, () => setFailed(true));
  }, [run]);
  useEffect(load, [load]);
  return (
    <div className="mt-3">
      {failed ? <LoadFailure retry={load} /> : rows === null ? <PageLoader compact /> : rows.length === 0 ? <p className="text-sm text-muted">Шаблонов нет.</p> : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl border border-line px-3 py-2 text-sm">
              <p className="font-medium">{row.title}</p>
              <p className="text-muted">{row.body}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="press h-8 rounded-xl border border-line px-2 text-xs" onClick={() => { setId(row.id); setTitle(row.title); setBody(row.body); }}>Править</button>
                <button type="button" className="press h-8 rounded-xl border border-line px-2 text-xs text-danger" disabled={busy} onClick={() => confirm({ title: "Удалить шаблон?", detail: `«${row.title}» больше нельзя будет использовать в ответах.`, danger: true, action: () => {
                  setBusy(true);
                  void deleteTemplate({ data: row.id }).then(() => { toast("Шаблон удалён"); load(); })
                    .catch((error: unknown) => toast.error(errOf(error, { ru: "Не удалился", en: "Could not delete the template", kk: "Үлгіні өшіру мүмкін болмады" }))).finally(() => setBusy(false));
                } })}>Удалить</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="mt-3 rounded-2xl border border-line p-3" onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        void saveTemplate({ data: { id: id || undefined, title, body } })
          .then(() => { toast("Шаблон сохранён"); setId(""); setTitle(""); setBody(""); load(); })
          .catch((error: unknown) => toast.error(errOf(error, { ru: "Не сохранилось", en: "Could not save", kk: "Сақтау мүмкін болмады" }))).finally(() => setBusy(false));
      }}>
        <p className="text-sm font-medium">{id ? "Правка шаблона" : "Новый шаблон"}</p>
        <input className="field mt-2" placeholder="Название" value={title} onChange={(event) => setTitle(event.target.value)} />
        <textarea className="field mt-2 min-h-20" placeholder="Текст" value={body} onChange={(event) => setBody(event.target.value)} />
        <button type="submit" disabled={busy} className="press mt-2 h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40">Сохранить</button>
      </form>
    </div>
  );
}

function Pager({ page, full, onPage }: { page: number; full: boolean; onPage: (page: number) => void }) {
  if (page === 0 && !full) return null;
  return (
    <div className="mt-3 flex items-center gap-2">
      <button type="button" disabled={page === 0} className="press h-9 rounded-xl border border-line px-3 text-xs disabled:opacity-40" onClick={() => onPage(page - 1)}>Назад</button>
      <span className="text-xs text-muted">Страница {page + 1}</span>
      <button type="button" disabled={!full} className="press h-9 rounded-xl border border-line px-3 text-xs disabled:opacity-40" onClick={() => onPage(page + 1)}>Дальше</button>
    </div>
  );
}
