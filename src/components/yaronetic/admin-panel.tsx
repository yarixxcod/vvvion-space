import { ProviderCareCard } from "./provider-care-card";
import { StudioAdmin } from "./studio-admin";
import { testServiceModel } from "@/lib/ai/service-runtime";
import { isServiceModel, servicePurpose, serviceModelName, type ServicePurpose } from "@/lib/ai/service-model";
import { MAX_MODEL_PROVIDERS } from "@/lib/ai/model-access";
import { ProviderStats } from "./provider-stats";
import { useEffect, useRef, useState } from "react";
import { Archive, BarChart3, Coins, Crown, FileText, LayoutGrid, Lock, MoreHorizontal, Trash2, Terminal, ShieldCheck, Cpu, Image, Key, LifeBuoy, Mic, Send, Server, Smartphone, Tag, TicketPercent, Users, type LucideIcon, Clapperboard, Wrench, Bot, Globe, HardDrive, Music2, PhoneCall } from "lucide-react";
import { toast } from "sonner";
import { HoldSheet } from "./hold-sheet";
import { adminOverview, type AdminOverview } from "@/lib/social/admin-overview";
import "./leisure.css";
import "./admin-panel.css";
import { AdminActionDialog } from "./admin-action-dialog";
import { adminDate } from "@/lib/admin-date";
import { readUiLang, useLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { uiLocale } from "@/lib/ui-format";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { CrashAdmin } from "@/components/yaronetic/crash-admin";
import { type AdminTabId as TabId } from "@/lib/admin-tab";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { ModelKeyInput } from "@/components/yaronetic/model-key-input";
import { MegaAdmin } from "@/components/yaronetic/mega-admin";
import { PersonFace, refreshFaceMarks } from "@/components/yaronetic/person-face";
import { VpnDeskCard } from "@/components/yaronetic/vpn-admin";
import { OnlineAdmin } from "@/components/yaronetic/online-admin";
import { GrabAdmin } from "@/components/yaronetic/grab-admin";
import { WhisperCard } from "@/components/yaronetic/whisper-card";
import { AppReleaseCard } from "@/components/yaronetic/app-release-admin";
import { CallRelayAdmin } from "@/components/yaronetic/call-relay-admin";
import { TelegramAdmin } from "@/components/yaronetic/telegram-admin";
import { PriceAdmin } from "@/components/yaronetic/price-admin";
import { PromoAdmin } from "@/components/yaronetic/promo-admin";
import { VoiceAdmin } from "@/components/yaronetic/voice-admin";
import { ApiAdmin } from "@/components/yaronetic/api-admin";
import { BackupAdmin, BackupChip } from "@/components/yaronetic/backup-admin";
import { AgentAdmin, LegalAdmin } from "./legal-agent-admin";
import { AgentPromptAdmin } from "./agent-prompt-admin";
import { ModerationDesk } from "@/components/yaronetic/moderation-desk";
import { getUsagePolicy, saveUsagePolicy, type UsagePolicy } from "@/lib/social/limits";
import {
  chatStats,
  listAdminImageModels,
  listAdminModels,
  listAdminTtsModels,
  listAttempts,
  listMembers,
  permanentlyDeleteMember,
  removeImageModel,
  removeModel,
  removeTtsModel,
  saveImageModel,
  saveModel,
  setForgeModelEnabled,
  saveTtsModel,
  setBan,
  setMemberPremium,
  grantMemberVubli,
  setRole,
  type AdminImageModel,
  type AdminModel,
  type AdminProvider,
  type AdminTtsModel,
  type AttemptRow,
  type MemberPage,
  type MemberRow,
} from "@/lib/social/admin";

const MODEL_RE = /^[A-Za-z0-9._:/-]+$/;
const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: "stats", label: "Статистика", icon: BarChart3 },
  { id: "people", label: "Участники", icon: Users },
  { id: "desk", label: "Поддержка", icon: LifeBuoy },
  { id: "watch", label: "Модерация и журнал", icon: ShieldCheck },
  { id: "agent", label: "Рассылки", icon: Send },
  { id: "models", label: "Модели чата", icon: Cpu },
  { id: "images", label: "Картинки", icon: Image },
  { id: "service", label: "Голос и распознавание", icon: Mic },
  { id: "studio", label: "Видео и голос", icon: Clapperboard },
  { id: "prompt", label: "Системный промпт", icon: Terminal },
  { id: "inner", label: "Служебные модели", icon: Wrench },
  { id: "api", label: "API", icon: Key },
  { id: "prices", label: "Цены", icon: Tag },
  { id: "promo", label: "Промокоды", icon: TicketPercent },
  { id: "legal", label: "Документы", icon: FileText },
  { id: "release", label: "Версии приложений", icon: Smartphone },
  { id: "telegram", label: "Telegram-бот", icon: Bot },
  { id: "servers", label: "Серверы", icon: Server },
  { id: "vpn", label: "VPN (Connect)", icon: Globe },
  { id: "mega", label: "Мегадиск", icon: HardDrive },
  { id: "music", label: "Музыка", icon: Music2 },
  { id: "calls", label: "Сервер звонков", icon: PhoneCall },
  { id: "backup", label: "Бэкап", icon: Archive },
];
/** Sections by meaning: the groups on top, the sections of the open one below. */
const GROUPS: { id: string; label: string; tabs: TabId[] }[] = [
  { id: "overview", label: "Обзор", tabs: ["stats"] },
  { id: "people", label: "Люди", tabs: ["people", "desk", "watch", "agent"] },
  { id: "ai", label: "ИИ", tabs: ["models", "images", "service", "studio", "prompt", "inner", "api"] },
  { id: "money", label: "Вубли", tabs: ["prices", "promo"] },
  { id: "site", label: "Сайт", tabs: ["legal", "release", "telegram"] },
  { id: "system", label: "Система", tabs: ["servers", "vpn", "mega", "music", "calls", "backup"] },
];
const tabOf = (id: TabId) => TABS.find((item) => item.id === id)!;


type DraftProvider = AdminProvider & { apiKey: string; clearKey: boolean; keepLegacyKey: boolean };

type ModelDraft = {
  purpose: ServicePurpose;
  name: string;
  previousName: string;
  displayName: string;
  icon: string;
  prompt: string;
  premiumOnly: boolean;
  providers: DraftProvider[];
};

type ImageDraft = {
  icon: string;
  requestConfig: string;
  name: string;
  previousName: string;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  clearKey: boolean;
  hasKey: boolean;
};

function messageOf(error: unknown, fallback: string) {
  return localizeKnownUiError(error, readUiLang()) ?? (error instanceof Error && error.message ? error.message : fallback);
}

function blankProvider(): DraftProvider {
  return { baseUrl: "https://api.x.ai/v1", apiKey: "", hasKey: false, clearKey: false, keepLegacyKey: false, model: "" };
}

function slugKey(value: string) {
  const ascii = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9._:/-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-./]+|[-./]+$/g, "")
    .slice(0, 80);
  return ascii && MODEL_RE.test(ascii) ? ascii : "";
}

function catalogKey(draft: ModelDraft) {
  const base = draft.previousName ? draft.name : slugKey(draft.displayName) || slugKey(draft.providers[0]?.model || "");
  return base || draft.purpose === "moderation" || draft.purpose === "look" ? serviceModelName(base,draft.purpose) : "";
}

function fromModel(model: AdminModel): ModelDraft {
  const providers = (model.providers.length ? model.providers : [blankProvider()]).slice(0, MAX_MODEL_PROVIDERS).map((item) => ({
    id: item.id,
    baseUrl: item.baseUrl,
    apiKey: "",
    hasKey: item.hasKey,
    clearKey: false,
    keepLegacyKey: !item.id && item.hasKey,
    model: item.model || model.name,
  }));
  return {
    purpose:servicePurpose(model.name),
    name: model.name,
    previousName: model.name,
    displayName: model.displayName,
    icon: model.icon,
    prompt: model.prompt,
    premiumOnly: Boolean(model.premiumOnly),
    providers,
  };
}

function blankModel(): ModelDraft {
  return { purpose:"chat", name: "", previousName: "", displayName: "", icon: "", prompt: "", premiumOnly: false, providers: [blankProvider()] };
}

function fromImage(model: AdminImageModel): ImageDraft {
  return {
    icon: model.icon,
    requestConfig: model.requestConfig,
    name: model.name,
    previousName: model.name,
    displayName: model.displayName,
    baseUrl: model.baseUrl,
    apiKey: "",
    clearKey: false,
    hasKey: model.hasKey,
  };
}

function blankImage(): ImageDraft {
  return {
    icon: "",
    requestConfig: "",
    name: "",
    previousName: "",
    displayName: "",
    baseUrl: "https://api.x.ai/v1",
    apiKey: "",
    clearKey: false,
    hasKey: false,
  };
}

type TtsDraft = ImageDraft & { voice: string };

function fromTts(model: AdminTtsModel): TtsDraft {
  return {
    icon: "",
    requestConfig: "",
    name: model.name,
    previousName: model.name,
    displayName: model.displayName,
    baseUrl: model.baseUrl,
    apiKey: "",
    clearKey: false,
    hasKey: model.hasKey,
    voice: model.voice || "alloy",
  };
}

function blankTts(): TtsDraft {
  return { ...blankImage(), baseUrl: "https://api.openai.com/v1", voice: "alloy" };
}

async function readIcon(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Иконка: png, jpeg или webp");
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close?.();
    throw new Error("Иконка не прочиталась");
  }
  ctx.drawImage(bmp, 0, 0, 96, 96);
  bmp.close?.();
  const blob =
    (await new Promise<Blob | null>((resolve) => canvas.toBlob((next) => resolve(next), "image/webp", 0.82))) ||
    (await new Promise<Blob | null>((resolve) => canvas.toBlob((next) => resolve(next), "image/jpeg", 0.82)));
  if (!blob) throw new Error("Иконка не прочиталась");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Иконка не прочиталась"));
    reader.readAsDataURL(blob);
  });
  if (data.length > 80_000 || !/^data:image\/(png|jpeg|webp);base64,/.test(data)) throw new Error("Иконка слишком большая");
  return data;
}

function useCatalogLoad<T>(active: boolean, fetch: () => Promise<T>) {
  const [value, setValue] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!active || value !== null) return;
    let cancelled = false;
    setFailed(false);
    void fetch().then((rows) => { if (!cancelled) setValue(rows); }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [active, fetch, revision, value]);
  const retry = () => { setFailed(false); setRevision((current) => current + 1); };
  return { value, setValue, failed, retry };
}

function CatalogLoad({ load, children }: {
  load: { value: unknown; failed: boolean; retry: () => void };
  children: React.ReactNode;
}) {
  return load.value !== null ? children : load.failed
    ? <SectionUnavailable retry={load.retry} network={false} />
    : <PageLoader />;
}

export function AdminPanel() {
  const tx = useTx();
  const navigate = useNavigate();
  const selectedByUrl = useSearch({ strict: false, select: (search) => search.adminTab });
  const [lastTab, setLastTab] = useState<TabId>("stats");
  const tab = selectedByUrl ?? lastTab;
  const scroll = useRef<HTMLDivElement>(null);
  const models = useCatalogLoad(tab === "models" || tab === "inner", listAdminModels);
  const images = useCatalogLoad(tab === "images", listAdminImageModels);
  const voices = useCatalogLoad(tab === "service", listAdminTtsModels);
  const policy = useCatalogLoad(tab === "models", getUsagePolicy);

  useEffect(() => {
    try {
      const id = sessionStorage.getItem("vvvion.admin.tab");
      const selected = TABS.find((item) => item.id === id);
      if (selected) setLastTab(selected.id);
    } catch { /* private storage is optional */ }
  }, []);

  function selectTab(id: TabId) {
    if (id === tab) return;
    setLastTab(id);
    void navigate({ to: "/", search: (previous) => ({ ...previous, place: "admin", adminTab: id }), replace: true });
    scroll.current?.scrollTo({ top: 0 });
    try { sessionStorage.setItem("vvvion.admin.tab", id); } catch { /* private storage is optional */ }
  }

  const [all, setAll] = useState(false);
  const group = GROUPS.find((item) => item.tabs.includes(tab)) ?? GROUPS[0];
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  useEffect(() => {
    let gone = false;
    const read = () => { if (!document.hidden) void adminOverview().then((next) => { if (!gone) setOverview(next); }, () => undefined); };
    read();
    const timer = window.setInterval(read, 60_000);
    return () => { gone = true; window.clearInterval(timer); };
  }, []);
  const heading = tabOf(tab).label;
  useEffect(() => {
    const before = document.title;
    document.title = `Админка — ${heading}`;
    return () => { document.title = before; };
  }, [heading]);
  // The open section is always in sight, even when it is the last one of a long row.
  useEffect(() => {
    for (const item of scroll.current?.querySelectorAll('.adm-groups [aria-selected="true"], .adm-tabs [aria-pressed="true"]') ?? []) item.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);
  const name = (id: TabId) => (id === "prompt" ? tx({ ru: "Системный промпт", en: "System prompt", kk: "Жүйелік промпт" }) : tabOf(id).label);
  // The busiest of the three tells how the machine feels.
  const load = overview ? Math.max(overview.host.cpu ?? 0, overview.host.memory ?? 0, overview.host.disk ?? 0) : 0;

  return (
    <div ref={scroll} className="adm h-full overflow-y-auto px-3 pt-1 pb-6 sm:px-4">
      <BackupChip />
      <div className="adm-live">
        <button type="button" className="press" onClick={() => selectTab("stats")}><span>Сервер</span><b data-state={!overview ? undefined : load >= 90 ? "bad" : load >= 75 ? "warn" : "ok"}>{!overview ? "…" : load >= 90 ? "Перегружен" : load >= 75 ? "Загружен" : "Норма"}</b></button>
        <button type="button" className="press" onClick={() => selectTab("people")}><span>В сети</span><b>{overview?.online ?? "…"}</b></button>
        <button type="button" className="press" onClick={() => selectTab("desk")}><span>Обращения</span><b data-state={overview?.tickets ? "warn" : undefined}>{overview?.tickets ?? "…"}</b></button>
      </div>
      <div className="adm-groups" role="tablist" aria-label="Группы разделов">
        {GROUPS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={item.id === group.id} className="press" onClick={() => { if (item.id !== group.id) selectTab(item.tabs[0]!); }}>{item.label}</button>)}
        <button type="button" className="press adm-all" onClick={() => setAll(true)} aria-label="Все разделы" title="Все разделы"><LayoutGrid aria-hidden="true" /></button>
      </div>
      {group.tabs.length > 1 ? <div className="lz-chips adm-tabs" role="group" aria-label={group.label}>
        {group.tabs.map((id) => { const Icon = tabOf(id).icon; return <button key={id} type="button" className="press" aria-pressed={tab === id} onClick={() => selectTab(id)}><Icon aria-hidden="true" />{name(id)}</button>; })}
      </div> : null}
      {all ? <HoldSheet title="Все разделы" onClose={() => setAll(false)}>
        <div className="adm-map">{GROUPS.map((item) => <section key={item.id}><h4>{item.label}</h4><div>
          {item.tabs.map((id) => { const Icon = tabOf(id).icon; return <button key={id} type="button" className="press" aria-current={tab === id ? "page" : undefined} onClick={() => { setAll(false); selectTab(id); }}><Icon aria-hidden="true" />{name(id)}</button>; })}
        </div></section>)}</div>
      </HoldSheet> : null}
      {tab === "telegram" ? <TelegramAdmin /> : null}
      {tab === "legal" ? <LegalAdmin /> : null}
      {tab === "agent" ? <AgentAdmin /> : null}
      {tab === "prompt" ? <AgentPromptAdmin /> : null}
      {tab === "people" ? <People /> : null}
      {tab === "models" ? <CatalogLoad load={models}><Models key="chat" models={models.value} policy={policy.value} onModels={models.setValue} onPolicy={policy.setValue} policyError={policy.failed} onRetryPolicy={policy.retry} /></CatalogLoad> : null}
      {tab === "images" ? <CatalogLoad load={images}><Images models={images.value} onChange={images.setValue} /></CatalogLoad> : null}
      {tab === "service" ? <div className="mt-4 space-y-5"><p className="text-sm text-muted">Whisper переводит голос в текст, модели озвучки читают ответы вслух.</p><GrabAdmin/><WhisperCard/><CatalogLoad load={voices}><Voices models={voices.value} onChange={voices.setValue}/></CatalogLoad></div> : null}
      {tab === "studio" ? <div className="mt-4 space-y-8"><StudioAdmin/><VoiceAdmin/></div> : null}
      {tab === "inner" ? <div className="mt-4 space-y-5"><p className="text-sm text-muted">Внутренние модели сайта. В чате и публичном API их не видно.</p><CatalogLoad load={models}><Models key="service" service models={models.value} policy={null} onModels={models.setValue} onPolicy={policy.setValue}/></CatalogLoad></div> : null}
      {tab === "calls" ? <div className="mt-4"><CallRelayAdmin/></div> : null}
      {tab === "vpn" ? <div className="mt-4"><VpnDeskCard /></div> : null}
      {tab === "music" ? <div className="mt-4"><OnlineAdmin /></div> : null}
      {tab === "mega" ? <div className="mt-4"><MegaAdmin /></div> : null}
      {tab === "desk" ? <ModerationDesk key="desk" part="desk" journal={null} /> : null}
      {tab === "watch" ? <ModerationDesk key="watch" part="watch" journal={<Journal />} /> : null}
      {tab === "stats" ? <><Overview data={overview} /><Stats /></> : null}
      {tab === "release" ? <><AppReleaseCard /><CrashAdmin /></> : null}
      {tab === "prices" ? <PriceAdmin /> : null}
      {tab === "promo" ? <div className="mt-4"><PromoAdmin /></div> : null}
      {tab === "api" ? <ApiAdmin /> : null}
      {tab === "backup" ? <BackupAdmin /> : null}
      {tab === "servers" ? (
        <div className="mt-4">
          <Host data={overview} />
        </div>
      ) : null}
    </div>
  );
}

function MemberMatch({ text, query }: { text: string; query: string }) {
  const index = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (index < 0) return <>{text}</>;
  return <>{text.slice(0, index)}<mark className="rounded bg-accent/20 px-px text-fg">{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>;
}

function People() {
  const lang = useLang();
  const [page, setPage] = useState<MemberPage | null>(null);
  const [index, setIndex] = useState(0);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "admin" | "banned" | "premium">("all");
  const [sort, setSort] = useState<"oldest" | "newest" | "balance">("newest");
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const mutation = useRef(false);
  const [confirmation, setConfirmation] = useState<{ member: MemberRow; title: string; detail?: string; danger?: boolean; task: () => Promise<unknown>; ok: string } | null>(null);
  const [eraseId, setEraseId] = useState<string | null>(null);
  const [eraseEmail, setEraseEmail] = useState("");
  const [grantTo, setGrantTo] = useState<string | null>(null);
  const [grantAmount, setGrantAmount] = useState("");
  const [grantReason, setGrantReason] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void listMembers({ data: { search: submittedSearch, page: index, filter, sort } }).then((next) => {
      if (!active) return;
      if (index > 0 && next.rows.length === 0) {
        setIndex(index - 1);
        return;
      }
      setPage(next);
    }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [submittedSearch, index, filter, sort, revision]);

  function reload() {
    setFailed(false);
    setPage(null);
    setRevision((value) => value + 1);
  }
  function applyQuery(query: string) {
    setSubmittedSearch(query);
    setIndex(0);
    setEraseId(null);
    setGrantTo(null);
    reload();
  }

  async function run(id: string, task: () => Promise<unknown>, ok: string) {
    if (mutation.current) return;
    mutation.current = true;
    setPendingId(id);
    try {
      await task();
      refreshFaceMarks();
      toast(ok);
      reload();
    } catch (error) {
      toast.error(messageOf(error, "Не получилось"));
    } finally {
      mutation.current = false;
      setPendingId(null);
    }
  }
  const busy = pendingId !== null;
  const disabled = busy || !page;
  const action = "press min-h-11 rounded-lg border border-line px-3 text-xs disabled:opacity-40";

  return (
    <div className="mt-4">
      <form className="mb-3 flex flex-wrap items-center gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (!busy) applyQuery(search.trim());
      }}>
        <input className="field min-w-32 flex-1" aria-label="Поиск участников" placeholder="Имя или почта" value={search} onChange={(event) => setSearch(event.target.value)} />
        <button className={action} disabled={busy}>Найти</button>
        {submittedSearch ? <button type="button" className={action} disabled={busy} onClick={() => { setSearch(""); applyQuery(""); }}>Сбросить поиск</button> : null}
      </form>
      <div className="mb-3 grid grid-cols-2 gap-2 text-sm">
        <select className="field" aria-label="Показать" value={filter} disabled={busy} onChange={(event) => { setFilter(event.target.value as typeof filter); applyQuery(submittedSearch); }}>
          <option value="all">Все участники</option><option value="premium">С Premium</option><option value="admin">Администраторы</option><option value="banned">Заблокированные</option>
        </select>
        <select className="field" aria-label="Порядок" value={sort} disabled={busy} onChange={(event) => { setSort(event.target.value as typeof sort); applyQuery(submittedSearch); }}>
          <option value="newest">Сначала новые</option><option value="oldest">Сначала давние</option><option value="balance">По Вублям</option>
        </select>
      </div>
      {submittedSearch ? <p className="mb-3 break-words text-sm text-muted">Результаты по запросу «{submittedSearch}»</p> : null}
      {!page ? failed ? <SectionUnavailable retry={reload} network={false} /> : <PageLoader /> : null}
      {page?.rows.length === 0 ? <p className="text-sm text-muted">Участники не найдены.</p> : null}
      <ul className="adm-people">
      {page?.rows.map((member) => {
        const self = member.id === page.viewerId;
        return (
        <li key={member.id} aria-busy={pendingId === member.id} data-banned={member.banned || undefined}>
          <PersonFace name={member.name} image={member.image} userId={member.id} size={42} />
          <div className="min-w-0 flex-1">
            <p className="adm-name"><b><MemberMatch text={member.name} query={submittedSearch} /></b>
              {self ? <i>вы</i> : null}{member.role === "admin" ? <i data-kind="admin">админ</i> : null}{member.premiumUntil ? <i data-kind="premium">Premium</i> : null}{member.banned ? <i data-kind="ban">закрыт</i> : null}</p>
            <p className="truncate text-xs text-muted"><MemberMatch text={member.email} query={submittedSearch} /></p>
            <p className="mt-1 text-xs text-muted"><strong className="font-semibold text-accent">{member.balance.toLocaleString(uiLocale(lang))} вуб</strong> · {adminDate(member.createdAt, lang)}</p>
            {pendingId === member.id ? <p role="status" className="mt-1 text-xs text-accent">Сохраняю изменение…</p> : null}
          </div>
          <button type="button" className="press adm-more" disabled={disabled} aria-haspopup="dialog" aria-label={`Управление: ${member.name}`} onClick={() => { setOpenId(member.id); setEraseId(null); setEraseEmail(""); setGrantTo(null); }}><MoreHorizontal aria-hidden="true" /></button>
        </li>
      );
      })}
      </ul>
      {(() => {
        const member = page?.rows.find((item) => item.id === openId);
        if (!member || !page) return null;
        const self = member.id === page.viewerId;
        const close = () => setOpenId(null);
        const ask = (request: Omit<NonNullable<typeof confirmation>, "member">) => { close(); setConfirmation({ member, ...request }); };
        return <HoldSheet title={member.email} onClose={close}>
          <div className="adm-sheet">
            <h3>{member.name}</h3>
            <p className="text-sm text-muted">{member.balance.toLocaleString(uiLocale(lang))} Вубли{member.premiumUntil ? ` · Premium до ${adminDate(member.premiumUntil, lang, true)}` : ""}</p>
            {grantTo === member.id ? (
              <div className="grid gap-2">
                <input className="field w-full" aria-label="Количество Вубли" inputMode="numeric" placeholder="Количество (1–100000)" value={grantAmount} onChange={(e) => setGrantAmount(e.target.value.replace(/\D/g, "").slice(0, 6))} />
                <input className="field w-full" aria-label="Причина начисления" maxLength={180} placeholder="Причина начисления" value={grantReason} onChange={(e) => setGrantReason(e.target.value)} />
                <button type="button" className="press adm-main" disabled={disabled || !grantReason.trim() || !Number.isSafeInteger(Number(grantAmount)) || Number(grantAmount) < 1 || Number(grantAmount) > 100000} onClick={() => { close(); void run(member.id, async () => {
                  await grantMemberVubli({ data: { id: member.id, amount: Number(grantAmount), reason: grantReason } });
                  setGrantTo(null); setGrantAmount(""); setGrantReason("");
                }, "Вубли начислены"); }}>Подтвердить начисление</button>
              </div>
            ) : <div className="adm-acts">
              <button type="button" disabled={disabled || self} className="press adm-main" onClick={() => { setGrantTo(member.id); setGrantAmount("500"); setGrantReason(""); }}><Coins aria-hidden="true" />Начислить Вубли</button>
              <button type="button" disabled={disabled} className="press" onClick={() => ask({
                title: member.premiumUntil ? "Снять Premium?" : "Выдать Premium?",
                task: () => setMemberPremium({ data: { id: member.id, grant: !member.premiumUntil } }),
                ok: member.premiumUntil ? "Premium снят" : "Premium выдан",
              })}><Crown aria-hidden="true" />{member.premiumUntil ? "Снять Premium" : "Дать Premium"}</button>
              <button type="button" disabled={disabled || self} className="press" onClick={() => ask({
                title: member.role === "admin" ? "Снять роль администратора?" : "Выдать права администратора?",
                detail: member.role === "admin" ? "Доступ к панели управления будет закрыт." : "Участник получит доступ к управлению сервисом. Если аккаунт заблокирован, его блок будет снят.",
                danger: true, task: () => setRole({ data: { id: member.id, role: member.role === "admin" ? "member" : "admin" } }),
                ok: member.role === "admin" ? "Роль снята" : "Теперь админ",
              })}><ShieldCheck aria-hidden="true" />{member.role === "admin" ? "Снять админа" : "Сделать админом"}</button>
            </div>}
            {self ? <p className="text-xs text-muted">Свою роль нельзя снять здесь. Начисление может сделать другой администратор.</p> : member.role === "admin" ? <p className="text-xs text-muted">Чтобы закрыть доступ к аккаунту, сначала снимите роль администратора.</p> : null}
            {!self && member.role !== "admin" ? <section className="adm-danger" aria-label="Опасные действия">
              <h4>Опасные действия</h4>
              {eraseId === member.id ? (
                <div className="grid gap-2">
                  <p className="text-sm">Удаление аккаунта необратимо. Закрытые резервные копии очищаются по их сроку хранения.</p>
                  <label className="block text-sm text-muted">Введите {member.email} для подтверждения
                    <input className="field mt-1 w-full" type="email" autoComplete="off" maxLength={320} value={eraseEmail} onChange={(event) => setEraseEmail(event.target.value)} /></label>
                  <button type="button" disabled={disabled || eraseEmail.trim().toLowerCase() !== member.email.toLowerCase()} className="press"
                    onClick={() => { close(); void run(member.id, async () => {
                      await permanentlyDeleteMember({ data: { id: member.id, confirmation: eraseEmail } });
                      setEraseId(null); setEraseEmail("");
                    }, "Аккаунт удалён"); }}>Удалить безвозвратно</button>
                </div>
              ) : <div className="adm-acts">
                <button type="button" disabled={disabled} className="press" onClick={() => ask({
                  title: member.banned ? "Разблокировать аккаунт?" : "Заблокировать аккаунт?",
                  detail: member.banned ? undefined : "Текущие сессии этого участника будут завершены.",
                  danger: !member.banned, task: () => setBan({ data: { id: member.id, banned: !member.banned } }),
                  ok: member.banned ? "Доступ открыт" : "Доступ закрыт",
                })}><Lock aria-hidden="true" />{member.banned ? "Разблокировать" : "Заблокировать"}</button>
                {member.name.trim().toLowerCase() !== "vvvion agent" ? <button type="button" disabled={disabled} className="press" onClick={() => { setEraseId(member.id); setEraseEmail(""); }}><Trash2 aria-hidden="true" />Удалить аккаунт</button> : null}
              </div>}
            </section> : null}
          </div>
        </HoldSheet>;
      })()}
      {page && (index > 0 || page.hasMore) ? <nav className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm" aria-label="Страницы участников">
        <button type="button" className={action} disabled={disabled || index === 0} onClick={() => { setIndex(index - 1); reload(); }}>Назад</button>
        <span>Страница {index + 1}</span>
        <button type="button" className={action} disabled={disabled || !page.hasMore} onClick={() => { setIndex(index + 1); reload(); }}>Дальше</button>
      </nav> : null}
      {confirmation ? <AdminActionDialog title={confirmation.title} danger={confirmation.danger} onCancel={() => setConfirmation(null)}
        onConfirm={() => { const request = confirmation; setConfirmation(null); void run(request.member.id, request.task, request.ok); }}>
        <p className="font-medium text-fg">{confirmation.member.name} · {confirmation.member.email}</p>
        {confirmation.detail ? <p className="mt-2">{confirmation.detail}</p> : null}
      </AdminActionDialog> : null}
    </div>
  );
}

export function Models({
  service=false,
  models,
  policy,
  onModels,
  onPolicy,
  policyError = false,
  onRetryPolicy,
}: {
  service?:boolean;
  models: AdminModel[] | null;
  policy: UsagePolicy | null;
  onModels: (rows: AdminModel[]) => void;
  onPolicy: (row: UsagePolicy) => void;
  policyError?: boolean;
  onRetryPolicy?: () => void;
}) {
  const freshModel=():ModelDraft=>({...blankModel(),purpose:service?"embedding":"chat",providers:[{...blankProvider(),baseUrl:service?"https://api.openai.com/v1":"https://api.x.ai/v1"}]});
  const [fresh, setFresh] = useState<ModelDraft>(freshModel);
  if (!models) return <PageLoader />;
  return (
    <div className="mt-4 space-y-3">
      {!service ? (policy ? <Limits policy={policy} onChange={onPolicy} /> : policyError ? <SectionUnavailable retry={onRetryPolicy} network={false} /> : <PageLoader compact />) : null}
      {!service ? <ProviderCareCard onRestored={() => { void listAdminModels().then(onModels, () => undefined); }} /> : null}
      {models.filter(model=>isServiceModel(model.name)===service).map((model) => (
        <ModelCard key={model.name} model={model} onSaved={onModels} onRemoved={onModels} />
      ))}
      <ModelForm
        title="Новая модель"
        draft={fresh}
        onChange={(patch) => setFresh((current) => ({ ...current, ...patch, providers: patch.providers ?? current.providers }))}
        onSaved={(rows) => {
          onModels(rows);
          setFresh(freshModel());
        }}
      />
    </div>
  );
}

function Limits({ policy, onChange }: { policy: UsagePolicy | null; onChange: (row: UsagePolicy) => void }) {
  const [requests, setRequests] = useState("");
  const [tokens, setTokens] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!policy) return;
    setRequests(policy.dailyRequests == null ? "" : String(policy.dailyRequests));
    setTokens(policy.dailyTokens == null ? "" : String(policy.dailyTokens));
  }, [policy]);

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const next = await saveUsagePolicy({
        data: {
          dailyRequests: requests.trim() === "" ? null : Number(requests),
          dailyTokens: tokens.trim() === "" ? null : Number(tokens),
        },
      });
      onChange(next);
      toast("Лимиты сохранены");
    } catch (error) {
      toast.error(messageOf(error, "Лимиты не сохранились"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-elev p-3">
      <h4 className="text-sm font-medium">Дневные лимиты</h4>
      <p className="mt-1 text-[13px] text-muted">Здесь базовые лимиты Free за последние 24 часа. Пустое поле отключает соответствующий лимит. С Premium общий предел запросов в 4 раза выше, токенов — в 5 раз. Купленные пакеты добавляются сверху.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="block text-xs text-faint">
          Запросов в сутки
          <input className="field mt-1 tabular-nums" inputMode="numeric" value={requests} placeholder="без лимита" onChange={(event) => setRequests(event.target.value.replace(/[^\d]/g, "").slice(0, 8))} />
        </label>
        <label className="block text-xs text-faint">
          Токенов в сутки
          <input className="field mt-1 tabular-nums" inputMode="numeric" value={tokens} placeholder="без лимита" onChange={(event) => setTokens(event.target.value.replace(/[^\d]/g, "").slice(0, 8))} />
        </label>
      </div>
      <button type="button" disabled={busy || !policy} className="press mt-3 h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40" onClick={() => void save()}>
        Сохранить лимиты
      </button>
    </section>
  );
}

function ModelCard({ model, onSaved, onRemoved }: { model: AdminModel; onSaved: (rows: AdminModel[]) => void; onRemoved: (rows: AdminModel[]) => void }) {
  const [draft, setDraft] = useState(() => fromModel(model));
  useEffect(() => setDraft(fromModel(model)), [model]);
  return (
    <ModelForm
      title={model.displayName || model.name}
      draft={draft}
      onChange={(patch) => setDraft((current) => ({ ...current, ...patch, providers: patch.providers ?? current.providers }))}
      onSaved={onSaved}
      forgeToggle={draft.purpose === "chat" && !model.name.toLowerCase().startsWith("service:") ? <ForgeModelToggle name={model.name} enabled={model.forgeEnabled} /> : null}
      onRemove={async () => {
        if (!window.confirm(`Удалить «${model.displayName || model.name}»?`)) return;
        onRemoved(await removeModel({ data: model.name }));
        toast("Модель удалена");
      }}
    />
  );
}

function ForgeModelToggle({ name, enabled }: { name: string; enabled: boolean }) {
  const tx = useTx();
  const [checked, setChecked] = useState(enabled);
  const [busy, setBusy] = useState(false);
  useEffect(() => setChecked(enabled), [name, enabled]);
  async function change(next: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      setChecked(await setForgeModelEnabled({ data: { name, enabled: next } }));
      toast.success(tx({ ru: "Доступ к Forge обновлён", en: "Forge access updated", kk: "Forge рұқсаты жаңартылды" }));
    } catch (error) {
      toast.error(messageOf(error, tx({ ru: "Не удалось изменить доступ к Forge", en: "Couldn't update Forge access", kk: "Forge рұқсатын өзгерту мүмкін болмады" })));
    } finally {
      setBusy(false);
    }
  }
  return <label className="mt-3 flex items-start gap-3 rounded-2xl border border-line bg-bg p-4">
    <input type="checkbox" className="mt-1 size-5 accent-[var(--accent)]" checked={checked} disabled={busy} onChange={event => void change(event.target.checked)} />
    <span>
      <span className="block text-sm font-semibold">{tx({ ru: "Разрешить в VVVion Forge", en: "Allow in VVVion Forge", kk: "VVVion Forge ішінде рұқсат беру" })}</span>
      <span className="mt-1 block text-xs text-muted">{tx({ ru: "Применяется сразу. Доступ в обычном чате и правила Premium не меняются.", en: "Applies immediately. Regular chat access and Premium rules stay unchanged.", kk: "Бірден қолданылады. Кәдімгі чат пен Premium ережелері өзгермейді." })}</span>
    </span>
  </label>;
}

function ModelForm({
  title,
  draft,
  onChange,
  onSaved,
  onRemove,
  forgeToggle,
}: {
  title: string;
  draft: ModelDraft;
  onChange: (patch: Partial<ModelDraft>) => void;
  onSaved: (rows: AdminModel[]) => void;
  onRemove?: () => Promise<void>;
  forgeToggle?: React.ReactNode;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);

  function patchProvider(index: number, patch: Partial<DraftProvider>) {
    onChange({
      providers: draft.providers.map((item, at) => (at === index ? { ...item, ...patch } : item)),
    });
  }

  async function save() {
    if (busy) return;
    const displayName = draft.displayName.trim();
    if (!displayName) {
      toast.error("Нужно название в списке");
      return;
    }
    if (draft.purpose === "moderation" && (draft.providers.length !== 1 || !draft.providers[0]?.baseUrl.trim().startsWith("https://"))) {
      toast.error(tx({ru:"Для модерации нужен один провайдер с HTTPS-адресом.",en:"Moderation requires one provider with an HTTPS URL.",kk:"Модерация үшін HTTPS мекенжайы бар бір провайдер қажет."}));
      return;
    }
    for (const provider of draft.providers) {
      const model = provider.model.trim();
      if (!model || model.length > 120 || !MODEL_RE.test(model)) {
        toast.error("У каждого провайдера своё имя модели: латиница, цифры и . _ : / -");
        return;
      }
    }
    const name = catalogKey({ ...draft, displayName });
    if (!name) {
      toast.error("Не из чего собрать внутренний ключ. Название или имя модели должно быть латиницей.");
      return;
    }
    setBusy(true);
    try {
      const rows = await saveModel({
        data: {
          name,
          previousName: draft.previousName,
          displayName,
          icon: draft.icon,
          prompt: draft.prompt.trim(),
          premiumOnly: draft.premiumOnly,
          providers: draft.providers.map((item) => ({
            id: item.id,
            baseUrl: item.baseUrl.trim(),
            apiKey: item.apiKey.trim(),
            clearKey: item.clearKey,
            keepLegacyKey: item.keepLegacyKey,
            model: item.model.trim(),
          })),
        },
      });
      onSaved(rows);
      toast("Модель сохранена");
    } catch (error) {
      toast.error(messageOf(error, "Модель не сохранилась"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-elev p-3">
      <h4 className="text-sm font-medium">{title}</h4>
      {draft.previousName && draft.purpose!=="chat"?<button type="button" className="press mt-2 min-h-11 rounded-xl border border-line px-3 text-sm" disabled={busy} onClick={()=>{setBusy(true);void testServiceModel({data:draft.previousName}).then(()=>toast.success("Служебная модель отвечает")).catch(error=>toast.error(messageOf(error,"Проверка не прошла"))).finally(()=>setBusy(false));}}>Проверить сохранённую модель</button>:null}
      <label className="mt-3 block text-xs text-muted">Назначение<select className="field mt-1" value={draft.purpose} onChange={event=>onChange({purpose:event.target.value as ServicePurpose})}><option value="chat">Модель чата и API</option><option value="embedding">Служебное · Эмбеддинги</option><option value="rerank">Служебное · Ранжирование</option><option value="internal">Служебное · Внутренние задачи</option><option value="moderation">{tx({ru:"Служебное · Модерация ленты",en:"Service · Feed moderation",kk:"Қызмет · Таспа модерациясы"})}</option><option value="look">{tx({ru:"Служебное · Внешность виона",en:"Service · Look of the vion",kk:"Қызмет · Вионның келбеті"})}</option></select></label>
      <p className="mt-1 text-[13px] text-muted">{draft.purpose==="chat"?"В списке чата видно название. У каждого провайдера свой адрес, ключ и имя модели. При ошибке пробуем следующий. Пустой ключ берёт ключ сервера.":draft.purpose==="look" ? tx({ru:"Рисует внешность виона по картинке и описанию. Нужна модель, которая видит картинки (VLM), с OpenAI-совместимым адресом. Рассуждения модели отбрасываются. Без неё рисуют обычные модели чата.",en:"Draws the look of the vion from a picture and words. It has to be a model that sees pictures (VLM) with an OpenAI-compatible address. Its reasoning is thrown away. Without it the chat models draw.",kk:"Вионның келбетін сурет пен сипаттама бойынша салады. Сурет көретін модель (VLM) керек. Модельдің ойлары ескерілмейді. Ол болмаса, чат модельдері салады."}):draft.purpose==="moderation" ? tx({ru:"Для ленты используется один активный модератор. Укажите HTTPS-адрес OpenAI-совместимого API, ключ и имя модели. Записи проверяются по очереди; текст и метаданные вложений передаются выбранному провайдеру.",en:"One active moderator reviews feed posts sequentially. Enter the OpenAI-compatible HTTPS API URL, key and model. The provider receives post text and attachment metadata.",kk:"Таспа жазбаларын бір модератор кезекпен тексереді. OpenAI-үйлесімді HTTPS API мекенжайын, кілтін және модель атауын енгізіңіз. Провайдерге мәтін мен тіркеме метадеректері жіберіледі."}) :"Служебная модель скрыта из чата и API. Укажите адрес, ключ и имя модели у провайдера. Внутренние текстовые модели используются для советов сайта; эмбеддинги и ранжирование проверяются своим методом API."}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr] sm:items-end">
        {draft.purpose==="chat"?<label className="block text-xs text-faint">
          Иконка
          <span className="mt-1 flex items-center gap-2">
            {draft.icon ? <img src={draft.icon} alt="" className="size-11 rounded-xl object-cover" /> : <span className="grid size-11 place-items-center rounded-xl border border-line text-xs text-faint">нет</span>}
            <label className="press inline-flex h-11 items-center gap-2 rounded-2xl border border-line bg-elev px-3 text-sm">
              Выбрать иконку
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  void readIcon(file)
                    .then((icon) => onChange({ icon }))
                    .catch((error: unknown) => toast.error(messageOf(error, "Иконка не подошла")));
                }}
              />
            </label>
          </span>
        </label>:null}
        <label className="block text-xs text-faint">
          Название в списке
          <input
            className="field mt-1"
            value={draft.displayName}
            maxLength={48}
            placeholder="Deepseek 4.1"
            onChange={(event) => onChange({ displayName: event.target.value })}
          />
        </label>
      </div>
      {draft.purpose==="chat"?<>
      <label className="mt-2 block text-xs text-faint">
        {tx({ ru: "Роль и голос модели", en: "Model role and voice", kk: "Модельдің рөлі мен дауысы" })}
        <textarea className="field mt-1 min-h-20 resize-y" value={draft.prompt} maxLength={8000} onChange={(event) => onChange({ prompt: event.target.value })} />
        <span className="mt-1 block">{tx({ ru: "Эта роль важнее общего стиля ИИ-чата. Она не меняет доступ к инструментам и правила безопасности.", en: "This role takes precedence over the default chat style. It does not change tool permissions or safeguards.", kk: "Бұл рөл чаттың әдепкі стилінен басым. Ол құралдарға рұқсат пен қауіпсіздік ережелерін өзгертпейді." })}</span>
      </label>
      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-accent/30 bg-accent/10 p-4">
        <input type="checkbox" className="mt-1 size-5 accent-[var(--accent)]" checked={draft.premiumOnly} onChange={event => onChange({ premiumOnly: event.target.checked })} />
        <span><span className="block text-sm font-semibold">Только VVVion Premium</span><span className="mt-1 block text-xs text-muted">Модель видна всем. Общение доступно только с действующей подпиской.</span></span>
      </label>
      {forgeToggle}
      </>:null}
      <p className="mt-4 text-sm font-medium">Провайдеры · {draft.providers.length} / {MAX_MODEL_PROVIDERS}</p>
      <p className="mt-1 text-xs text-muted">Новые запросы по очереди начинают с разных провайдеров. При ошибке запрос переходит к следующему в списке.</p>
      <div className="mt-3 space-y-2">
        {draft.providers.map((provider, index) => (
          <div key={provider.id || index} className="rounded-2xl border border-line bg-bg p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-faint">Провайдер {index + 1}</p>
              <span className="ml-auto inline-flex gap-1">
                <button type="button" disabled={index === 0} aria-label={`Поднять провайдер ${index + 1}`} className="press grid size-9 place-items-center rounded-lg border border-line disabled:opacity-30" onClick={() => { const next=[...draft.providers]; [next[index-1],next[index]]=[next[index],next[index-1]]; onChange({providers:next}); }}>↑</button>
                <button type="button" disabled={index === draft.providers.length-1} aria-label={`Опустить провайдер ${index + 1}`} className="press grid size-9 place-items-center rounded-lg border border-line disabled:opacity-30" onClick={() => { const next=[...draft.providers]; [next[index],next[index+1]]=[next[index+1],next[index]]; onChange({providers:next}); }}>↓</button>
              </span>
              {draft.providers.length > 1 ? (
                <button
                  type="button"
                  className="press h-8 rounded-lg px-2 text-xs text-danger"
                  onClick={() => onChange({ providers: draft.providers.filter((_, at) => at !== index) })}
                >
                  Убрать
                </button>
              ) : null}
            </div>
            <label className="mt-2 block text-xs text-faint">
              Эндпойнт
              <input className="field mt-1 font-mono text-sm" value={provider.baseUrl} maxLength={300} placeholder="https://api.example.com/v1" onChange={(event) => patchProvider(index, { baseUrl: event.target.value })} />
            </label>
            <label className="mt-2 block text-xs text-faint">
              Ключ
              <ModelKeyInput saved={!busy && draft.previousName && provider.hasKey && !provider.clearKey ? { kind: "catalog", name: draft.previousName, providerId: provider.id ?? null } : undefined} className="mt-1 font-mono text-sm" value={provider.apiKey} maxLength={400} autoComplete="off" label={`Ключ провайдера ${index + 1}`} placeholder={provider.hasKey && !provider.clearKey ? "Ключ сохранён" : "Введите ключ провайдера"} onChange={(apiKey) => patchProvider(index, { apiKey, clearKey: false })} />
            </label>
            <p className="mt-1 text-xs text-muted">
              {provider.hasKey && !provider.clearKey
                ? "Нажмите на глазок, чтобы ненадолго показать ключ. Чтобы заменить его, скройте ключ и введите новый. При смене домена старый ключ не переносится."
                : draft.purpose === "chat" ? "Серверный ключ можно использовать только для *.x.ai, если он настроен. Для остальных адресов нужен отдельный ключ." : "Для служебного провайдера нужен отдельный ключ."}
            </p>
            {provider.hasKey && draft.purpose === "chat" ? <label className="mt-2 flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={provider.clearKey} onChange={(event) => patchProvider(index, { clearKey: event.target.checked, apiKey: "" })} />
              Удалить сохранённый ключ и использовать серверный ключ xAI
            </label> : null}
            <label className="mt-2 block text-xs text-faint">
              Имя модели на этом сервере
              <input className="field mt-1 font-mono text-sm" value={provider.model} maxLength={120} placeholder="deepseek-chat или deepseek/deepseek-4.1" onChange={(event) => patchProvider(index, { model: event.target.value })} />
            </label>
          </div>
        ))}
      </div>
      {draft.purpose !== "moderation" && draft.providers.length < MAX_MODEL_PROVIDERS ? (
        <button type="button" className="press mt-2 h-9 rounded-xl px-2 text-xs text-muted" onClick={() => onChange({ providers: [...draft.providers, blankProvider()] })}>
          Ещё провайдер
        </button>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void save()}>
          Сохранить
        </button>
        {onRemove ? (
          <button
            type="button"
            disabled={busy}
            className="press h-10 rounded-xl border border-line px-3 text-sm text-danger disabled:opacity-40"
            onClick={() => {
              setBusy(true);
              void onRemove()
                .catch((error: unknown) => toast.error(messageOf(error, "Не удалось удалить")))
                .finally(() => setBusy(false));
            }}
          >
            Удалить
          </button>
        ) : null}
        {draft.icon ? (
          <button type="button" className="press h-10 rounded-xl px-3 text-sm text-muted" onClick={() => onChange({ icon: "" })}>
            Убрать иконку
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Images({ models, onChange }: { models: AdminImageModel[] | null; onChange: (rows: AdminImageModel[]) => void }) {
  const [fresh, setFresh] = useState<ImageDraft>(blankImage);
  if (!models) return <PageLoader />;
  return (
    <div className="mt-4 space-y-3">
      {models.map((model) => (
        <ImageCard key={model.name} model={model} onChange={onChange} />
      ))}
      <ImageForm
        title="Новая модель картинок"
        draft={fresh}
        onChange={(patch) => setFresh((current) => ({ ...current, ...patch }))}
        onSaved={(rows) => {
          onChange(rows);
          setFresh(blankImage());
        }}
      />
    </div>
  );
}

function ImageCard({ model, onChange }: { model: AdminImageModel; onChange: (rows: AdminImageModel[]) => void }) {
  const [draft, setDraft] = useState(() => fromImage(model));
  useEffect(() => setDraft(fromImage(model)), [model]);
  return (
    <ImageForm
      title={model.displayName || model.name}
      draft={draft}
      onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
      onSaved={onChange}
      onRemove={async () => {
        if (!window.confirm(`Удалить «${model.displayName || model.name}»?`)) return;
        onChange(await removeImageModel({ data: model.name }));
        toast("Модель удалена");
      }}
    />
  );
}

function ImageForm({
  title,
  draft,
  onChange,
  onSaved,
  onRemove,
}: {
  title: string;
  draft: ImageDraft;
  onChange: (patch: Partial<ImageDraft>) => void;
  onSaved: (rows: AdminImageModel[]) => void;
  onRemove?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    const name = draft.name.trim();
    if (!name || name.length > 80 || !MODEL_RE.test(name)) {
      toast.error("Имя модели картинок: латиница, цифры и . _ : / -");
      return;
    }
    setBusy(true);
    try {
      const rows = await saveImageModel({
        data: {
          name,
          previousName: draft.previousName,
          displayName: draft.displayName.trim() || name,
          baseUrl: draft.baseUrl.trim(),
          apiKey: draft.apiKey.trim(),
          clearKey: draft.clearKey,
          icon: draft.icon,
          requestConfig: draft.requestConfig,
        },
      });
      onSaved(rows);
      toast("Модель сохранена");
    } catch (error) {
      toast.error(messageOf(error, "Модель не сохранилась"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-elev p-3">
      <h4 className="text-sm font-medium">{title}</h4>
      <label className="mt-3 block text-xs text-faint">
        Название в списке
        <input className="field mt-1" value={draft.displayName} maxLength={48} placeholder="Flux" onChange={(event) => onChange({ displayName: event.target.value })} />
      </label>
      <div className="mt-3 flex items-center gap-3">
        {draft.icon ? <img src={draft.icon} alt="" className="size-12 rounded-xl object-cover" /> : <span className="grid size-12 place-items-center rounded-xl border border-line text-xs text-faint">Нет иконки</span>}
        <label className="cursor-pointer rounded-xl border border-line px-3 py-2 text-sm">Загрузить иконку
          <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readIcon(file).then((icon) => onChange({ icon })).catch((error: unknown) => toast.error(messageOf(error, "Ошибка иконки"))); event.target.value = ""; }} />
        </label>
        {draft.icon ? <button type="button" className="text-xs text-muted" onClick={() => onChange({ icon: "" })}>Убрать</button> : null}
      </div>
      <label className="mt-2 block text-xs text-faint">
        Дополнительные параметры генерации (JSON, необязательно)
        <textarea className="field mt-1 min-h-36 font-mono text-xs" spellCheck={false} value={draft.requestConfig} onChange={(event) => onChange({ requestConfig: event.target.value })} placeholder={'{"width":1024,"height":1024,"steps":4,"seed":0,"path":"/images/generations"}'} />
        <span className="mt-1 block text-xs text-muted">Можно оставить пустым. Промпт берётся из чата, ID модели — из поля ниже. Поддерживаются path, width, height, steps, seed, n, size, response_format, extra. Для DeepAI укажи width и height, для OpenAI обычно ничего не нужно.</span>
      </label>
      <label className="mt-2 block text-xs text-faint">
        Модель
        <input className="field mt-1 font-mono text-sm" value={draft.name} maxLength={80} placeholder="grok-2-image" onChange={(event) => onChange({ name: event.target.value })} />
      </label>
      <label className="mt-2 block text-xs text-faint">
        Эндпойнт
        <input className="field mt-1 font-mono text-sm" value={draft.baseUrl} maxLength={300} onChange={(event) => onChange({ baseUrl: event.target.value })} />
      </label>
      <label className="mt-2 block text-xs text-faint">
        Ключ
        <ModelKeyInput saved={!busy && draft.previousName && draft.hasKey && !draft.clearKey ? { kind: "image", name: draft.previousName } : undefined} className="mt-1 font-mono text-sm" value={draft.apiKey} maxLength={400} autoComplete="off" label="Ключ модели картинок" placeholder={draft.hasKey && !draft.clearKey ? "Сохранён, введите новый чтобы заменить" : "Ключ"} onChange={(apiKey) => onChange({ apiKey, clearKey: false })} />
      </label>
      {draft.hasKey ? (
        <label className="mt-2 flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={draft.clearKey} onChange={(event) => onChange({ clearKey: event.target.checked, apiKey: event.target.checked ? "" : draft.apiKey })} />
          Убрать сохранённый ключ
        </label>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void save()}>
          Сохранить
        </button>
        {onRemove ? (
          <button
            type="button"
            disabled={busy}
            className="press h-10 rounded-xl border border-line px-3 text-sm text-danger disabled:opacity-40"
            onClick={() => {
              setBusy(true);
              void onRemove()
                .catch((error: unknown) => toast.error(messageOf(error, "Не удалось удалить")))
                .finally(() => setBusy(false));
            }}
          >
            Удалить
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Voices({ models, onChange }: { models: AdminTtsModel[] | null; onChange: (rows: AdminTtsModel[]) => void }) {
  const [fresh, setFresh] = useState<TtsDraft>(blankTts);
  if (!models) return <PageLoader />;
  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm text-muted">Озвучка ответов. Берётся первая модель с ключом. Запрос идёт на /audio/speech, как у OpenAI.</p>
      {models.map((model) => (
        <TtsCard key={model.name} model={model} onChange={onChange} canRemove={models.length > 1} />
      ))}
      <TtsForm
        title="Новая модель голоса"
        draft={fresh}
        onChange={(patch) => setFresh((current) => ({ ...current, ...patch }))}
        onSaved={(rows) => {
          onChange(rows);
          setFresh(blankTts());
        }}
      />
    </div>
  );
}

function TtsCard({ model, onChange, canRemove }: { model: AdminTtsModel; onChange: (rows: AdminTtsModel[]) => void; canRemove: boolean }) {
  const [draft, setDraft] = useState(() => fromTts(model));
  useEffect(() => setDraft(fromTts(model)), [model]);
  return (
    <TtsForm
      title={model.displayName || model.name}
      draft={draft}
      onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
      onSaved={onChange}
      onRemove={canRemove ? async () => {
        if (!window.confirm(`Удалить «${model.displayName || model.name}»?`)) return;
        onChange(await removeTtsModel({ data: model.name }));
        toast("Модель удалена");
      } : undefined}
    />
  );
}

function TtsForm({
  title,
  draft,
  onChange,
  onSaved,
  onRemove,
}: {
  title: string;
  draft: TtsDraft;
  onChange: (patch: Partial<TtsDraft>) => void;
  onSaved: (rows: AdminTtsModel[]) => void;
  onRemove?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    const name = draft.name.trim();
    if (!name || name.length > 80 || !MODEL_RE.test(name)) {
      toast.error("Имя модели голоса: латиница, цифры и . _ : / -");
      return;
    }
    setBusy(true);
    try {
      const rows = await saveTtsModel({
        data: {
          name,
          previousName: draft.previousName,
          displayName: draft.displayName.trim() || name,
          baseUrl: draft.baseUrl.trim(),
          apiKey: draft.apiKey.trim(),
          clearKey: draft.clearKey,
          voice: draft.voice.trim() || "alloy",
        },
      });
      onSaved(rows);
      toast("Модель сохранена");
    } catch (error) {
      toast.error(messageOf(error, "Модель не сохранилась"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-elev p-3">
      <h4 className="text-sm font-medium">{title}</h4>
      <label className="mt-3 block text-xs text-faint">
        Название в списке
        <input className="field mt-1" value={draft.displayName} maxLength={48} placeholder="OpenAI TTS" onChange={(event) => onChange({ displayName: event.target.value })} />
      </label>
      <label className="mt-2 block text-xs text-faint">
        Модель
        <input className="field mt-1 font-mono text-sm" value={draft.name} maxLength={80} placeholder="tts-1" onChange={(event) => onChange({ name: event.target.value })} />
      </label>
      <label className="mt-2 block text-xs text-faint">
        Голос
        <input className="field mt-1 font-mono text-sm" value={draft.voice} maxLength={80} placeholder="alloy" onChange={(event) => onChange({ voice: event.target.value })} />
      </label>
      <label className="mt-2 block text-xs text-faint">
        Эндпойнт
        <input className="field mt-1 font-mono text-sm" value={draft.baseUrl} maxLength={300} onChange={(event) => onChange({ baseUrl: event.target.value })} />
      </label>
      <label className="mt-2 block text-xs text-faint">
        Ключ
        <ModelKeyInput saved={!busy && draft.previousName && draft.hasKey && !draft.clearKey ? { kind: "tts", name: draft.previousName } : undefined} className="mt-1 font-mono text-sm" value={draft.apiKey} maxLength={400} autoComplete="off" label="Ключ модели голоса" placeholder={draft.hasKey && !draft.clearKey ? "Сохранён, введите новый чтобы заменить" : "Ключ"} onChange={(apiKey) => onChange({ apiKey, clearKey: false })} />
      </label>
      {draft.hasKey ? (
        <label className="mt-2 flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={draft.clearKey} onChange={(event) => onChange({ clearKey: event.target.checked, apiKey: event.target.checked ? "" : draft.apiKey })} />
          Убрать сохранённый ключ
        </label>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void save()}>
          Сохранить
        </button>
        {onRemove ? (
          <button
            type="button"
            disabled={busy}
            className="press h-10 rounded-xl border border-line px-3 text-sm text-danger disabled:opacity-40"
            onClick={() => {
              setBusy(true);
              void onRemove()
                .catch((error: unknown) => toast.error(messageOf(error, "Не удалось удалить")))
                .finally(() => setBusy(false));
            }}
          >
            Удалить
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Journal() {
  const lang = useLang();
  const [rows, setRows] = useState<AttemptRow[] | null>(null);
  const [span, setSpan] = useState<5 | 30>(5);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let dead = false;
    void listAttempts({ data: { days: span } }).then((next) => {
      if (!dead) setRows(next);
    }, () => { if (!dead) setFailed(true); });
    return () => { dead = true; };
  }, [span, revision]);
  function changeSpan(value: 5 | 30) {
    if (span === value) return;
    setRows(null); setFailed(false); setSpan(value);
  }
  if (!rows) return failed ? <SectionUnavailable network={false} retry={() => { setFailed(false); setRevision((value) => value + 1); }} /> : <PageLoader />;
  return (
    <div className="mt-4">
      <h4 className="text-sm font-semibold">Попытки запросов в ИИ-чате</h4>
      <p className="my-2 text-xs text-muted">Последние 40 записей за выбранный срок. Это журнал только для просмотра.</p>
      <div className="flex gap-1">
        {([5, 30] as const).map((value) => <button key={value} type="button" aria-pressed={span === value}
          className={span === value ? "press h-11 rounded-xl bg-subtle px-3 text-xs" : "press h-11 rounded-xl px-3 text-xs text-muted"}
          onClick={() => changeSpan(value)}>{value} дней</button>)}
      </div>
      {rows.length === 0 ? <p className="mt-3 text-sm text-muted">За этот срок пусто.</p> : null}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th className="px-2 py-1 font-medium">Кто</th>
              <th className="px-2 py-1 font-medium">Модель</th>
              <th className="px-2 py-1 font-medium">Время</th>
              <th className="px-2 py-1 font-medium">Статус</th>
              <th className="px-2 py-1 font-medium">Режим</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-2 py-1 align-top">{row.who}</td>
                <td className="px-2 py-1 align-top">{row.model}</td>
                <td className="px-2 py-1 align-top text-xs text-faint whitespace-nowrap">{adminDate(row.createdAt, lang, true)}</td>
                <td className="px-2 py-1 align-top">
                  {row.ok ? <span className="text-xs text-muted">ок</span> : <span className="rounded-full px-2 text-xs text-danger">ошибка</span>}
                </td>
                <td className="px-2 py-1 align-top text-muted">{row.mode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Meter({ label, value }: { label: string; value: number | null }) {
  return <div className="adm-meter" data-state={value === null ? undefined : value >= 90 ? "bad" : value >= 75 ? "warn" : undefined}>
    <p><span>{label}</span><b>{value === null ? "нет данных" : `${value}%`}</b></p><i><i style={{ inlineSize: `${value ?? 0}%` }} /></i></div>;
}

/** The load of the machine that runs the site. */
function Host({ data }: { data: AdminOverview | null }) {
  if (!data) return null;
  const hours = Math.floor(data.host.uptime / 3600);
  return <section className="adm-card mb-4"><h4>Сервер сайта</h4>
    <Meter label="Процессор" value={data.host.cpu} /><Meter label="Память" value={data.host.memory} /><Meter label="Диск" value={data.host.disk} />
    <p className="text-xs text-muted">Работает без перезапуска {hours >= 48 ? `${Math.floor(hours / 24)} дн.` : hours ? `${hours} ч` : `${Math.max(1, Math.floor(data.host.uptime / 60))} мин`}. {data.backupAt ? `Последний перенос копии: ${adminDate(data.backupAt, "ru", true)}.` : "Переноса копии на другой сервер ещё не было."}</p></section>;
}

function Overview({ data }: { data: AdminOverview | null }) {
  const lang = useLang();
  const num = (value: number) => value.toLocaleString(uiLocale(lang));
  if (!data) return null;
  const change = data.askedBefore ? Math.round(((data.asked - data.askedBefore) / data.askedBefore) * 100) : null;
  const top = Math.max(1, ...data.days.map((item) => item.requests));
  const day = new Intl.DateTimeFormat(uiLocale(lang), { weekday: "short", timeZone: "UTC" });
  return <>
    <div className="adm-tiles">
      <div><span>Запросы за 24 часа</span><b>{num(data.asked)}</b><small>{change === null ? "вчера запросов не было" : `${change > 0 ? "+" : ""}${change}% к прошлым суткам`}</small></div>
      <div><span>Без ответа</span><b data-state={data.asked > 20 && data.failed / data.asked > .15 ? "warn" : undefined}>{num(data.failed)}</b><small>{data.asked ? `${Math.round((data.failed / data.asked) * 100)}% за 24 часа` : "за 24 часа"}</small></div>
      <div><span>Новые за неделю</span><b>{num(data.week)}</b><small>всего {num(data.members)}</small></div>
      <div><span>Артефакты</span><b>{num(data.made)}</b><small>сохранено за неделю</small></div>
    </div>
    <section className="adm-card" aria-label="Запросы по дням"><h4>Запросы, 7 дней</h4>
      <div className="adm-bars">{data.days.map((item) => <div key={item.day}><b>{num(item.requests)}</b><i style={{ blockSize: `${Math.max(2, (item.requests / top) * 100)}%` }} /><span>{day.format(new Date(`${item.day}T00:00:00Z`))}</span></div>)}</div>
    </section>
  </>;
}

function Stats() {
  const locale = uiLocale(useLang());
  const load = useCatalogLoad(true, chatStats);
  const row = load.value;
  if (!row) return load.failed ? <SectionUnavailable network={false} retry={load.retry} /> : <PageLoader />;
  const maxTokens = Math.max(1, ...row.days.map((item) => item.tokens), ...row.models.map((item) => item.tokens));
  const num = (value: number) => value.toLocaleString(locale);
  return (
    <div className="mt-4">
      <p className="text-xs text-faint">Чат с ИИ · последние 14 дней</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <div className="rounded-[1.4rem] border border-line bg-elev px-4 py-3">
          <p className="text-xs tracking-[0.16em] text-faint uppercase">Запросы</p>
          <p className="mt-1 font-serif text-4xl tabular-nums">{num(row.requests)}</p>
        </div>
        <div className="rounded-[1.4rem] border border-line bg-elev px-4 py-3">
          <p className="text-xs tracking-[0.16em] text-faint uppercase">Прошли</p>
          <p className="mt-1 font-serif text-4xl tabular-nums">{num(row.ok)}</p>
        </div>
        <div className="rounded-[1.4rem] border border-line bg-elev px-4 py-3">
          <p className="text-xs tracking-[0.16em] text-faint uppercase">Токены</p>
          <p className="mt-1 font-serif text-4xl tabular-nums">{num(row.tokens)}</p>
        </div>
      </div>
      <section className="mt-4 rounded-[1.4rem] border border-line bg-elev p-4">
        <h4 className="text-sm font-medium">По дням</h4>
        <p className="mt-1 text-xs text-muted">запросы · токены</p>
        {row.days.length === 0 ? <p className="mt-2 text-sm text-muted">Пока пусто.</p> : null}
        <ul className="mt-3 space-y-2">
          {row.days.map((item) => (
            <li key={item.day} className="grid grid-cols-[3.2rem_1fr_auto] items-center gap-2 text-xs">
              <span className="text-faint tabular-nums">{item.day}</span>
              <span className="h-2 overflow-hidden rounded-full bg-subtle">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(6, (item.tokens / maxTokens) * 100)}%` }} />
              </span>
              <span className="tabular-nums text-muted">{num(item.requests)} · {num(item.tokens)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-3 rounded-[1.4rem] border border-line bg-elev p-4">
        <h4 className="text-sm font-medium">По моделям</h4>
        <p className="mt-1 text-xs text-muted">запросы · токены</p>
        {row.models.length === 0 ? <p className="mt-2 text-sm text-muted">Пока пусто.</p> : null}
        <ul className="mt-3 space-y-3">
          {row.models.map((item) => (
            <li key={item.model}>
              <div className="flex items-baseline justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {item.icon ? <img src={item.icon} alt="" className="size-5 shrink-0 rounded-full object-cover" /> : null}
                <p className="min-w-0 truncate text-sm">{item.model}</p>
              </div>
                <p className="shrink-0 text-xs tabular-nums text-faint">{num(item.requests)} · {num(item.tokens)}</p>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-subtle">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(4, (item.tokens / maxTokens) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <ProviderStats rows={row.providers || []} totals={row.providerTotals} modelSpeeds={row.modelSpeeds || []} />
    </div>
  );
}
