import "./notification-settings.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Bell, CalendarDays, ChevronRight, Clock3, CreditCard, Eye, Headphones, LockKeyhole, MessageCircle, Newspaper, Play, ShieldCheck, Sparkles, Volume2, VolumeX, WalletCards, Zap, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import {
  appAskNotifications,
  appNotificationsEnabled,
  appOpenNotificationSettings,
  isApp,
  rememberPreview,
} from "@/lib/app-bridge";
import { getBearerToken } from "@/lib/auth/client";
import { windowsShellFrom } from "@/lib/desktop-shell";
import { haptic } from "@/lib/haptic";
import { useTx } from "@/lib/lang";
import { SOUND_PACKS, type SoundPack } from "@/lib/notification-tones";
import { previewNotificationTone, setSoundPack, setSoundsEnabled, soundPack, soundsEnabled } from "@/lib/sounds";
import { PUSH_DEFAULTS as DEFAULTS, settingsFrom, type PushSettings } from "@/lib/social/push-policy";

const DENIALS = "vvvion.notify.denials";

function hour(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
}

function lowEndOn() {
  try {
    const stored = Number(localStorage.getItem("vv.lowend") || "0");
    return stored > 0 && Date.now() - stored < 7 * 86_400_000;
  } catch {
    return false;
  }
}

function applyLowEnd(on: boolean) {
  try {
    if (on) localStorage.setItem("vv.lowend", String(Date.now()));
    else localStorage.removeItem("vv.lowend");
  } catch {
    /* private mode */
  }
  document.documentElement.classList.toggle("vv-lowend", on);
  try {
    window.VvvionApp?.setLowEnd?.(on);
  } catch {
    /* the shell has gone */
  }
}

function headers() {
  const next = new Headers({ "content-type": "application/json" });
  const token = getBearerToken();
  if (token) next.set("Authorization", `Bearer ${token}`);
  return next;
}

function NotificationTitle({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return <header className="vv-notify-head">
    <span className="vv-notify-glyph" aria-hidden="true"><Icon size={20} /></span>
    <div className="min-w-0">
      <h3 className="font-semibold text-sm">{title}</h3>
      <p className="text-xs text-muted">{description}</p>
    </div>
  </header>;
}

function ToggleRow({ icon: Icon, label, hint, on, inactive = false, onToggle }: {
  icon: LucideIcon; label: string; hint?: string; on: boolean; inactive?: boolean; onToggle(): void;
}) {
  const id = useId();
  return <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-labelledby={id}
    aria-describedby={hint ? `${id}-hint` : undefined}
    aria-disabled={inactive || undefined}
    className="vv-notify-row"
    onClick={() => { if (!inactive) onToggle(); }}
  >
    <Icon className="vv-notify-row-icon" size={17} aria-hidden="true" />
    <span className="vv-notify-row-copy">
      <span id={id} className="block text-sm font-medium">{label}</span>
      {hint ? <span id={`${id}-hint`} className="block text-xs text-muted">{hint}</span> : null}
    </span>
    <span className="vv-notify-switch" aria-hidden="true"><span /></span>
  </button>;
}

const toneLabels = {
  soft: { ru: "Мягкий", en: "Soft", kk: "Жұмсақ" },
  glass: { ru: "Стекло", en: "Glass", kk: "Шыны" },
  wood: { ru: "Дерево", en: "Wood", kk: "Ағаш" },
  pulse: { ru: "Пульс", en: "Pulse", kk: "Пульс" },
  drop: { ru: "Капля", en: "Drop", kk: "Тамшы" },
  orbit: { ru: "Орбита", en: "Orbit", kk: "Орбита" },
  dawn: { ru: "Рассвет", en: "Dawn", kk: "Таң" },
  chime: { ru: "Перезвон", en: "Chime", kk: "Сыңғыр" },
} satisfies Record<SoundPack, { ru: string; en: string; kk: string }>;

function Group({ children }: { children: ReactNode }) {
  return <div className="vv-notify-group">{children}</div>;
}

export function NotificationSoundCard() {
  const tx = useTx();
  const title = useId();
  const [on, setOn] = useState(false);
  const [pack, setPack] = useState<SoundPack>("soft");
  useEffect(() => {
    const pull = () => {
      setOn(soundsEnabled());
      setPack(soundPack());
    };
    pull();
    window.addEventListener("vvvion-sounds", pull);
    window.addEventListener("storage", pull);
    return () => {
      window.removeEventListener("vvvion-sounds", pull);
      window.removeEventListener("storage", pull);
    };
  }, []);
  return <section className="vv-account-settings-group vv-notify-card">
    <NotificationTitle icon={Headphones}
      title={tx({ ru: "Звук уведомлений", en: "Notification sound", kk: "Хабарлама дыбысы" })}
      description={tx({ ru: "Сигналы внутри VVVion на этом устройстве.", en: "Sounds inside VVVion on this device.", kk: "Осы құрылғыдағы VVVion дыбыстары." })}
    />
    <Group>
      <ToggleRow icon={on ? Volume2 : VolumeX} on={on}
        label={tx({ ru: "Звуки в VVVion", en: "Sounds in VVVion", kk: "VVVion дыбыстары" })}
        onToggle={() => { haptic("light"); setSoundsEnabled(!on); }}
      />
    </Group>
    <div className="vv-notify-tones-head">
      <h4 className="text-xs font-semibold text-muted" id={title}>{tx({ ru: "Мелодия", en: "Tone", kk: "Әуен" })}</h4>
      <button type="button" className="vv-notify-preview" onClick={() => previewNotificationTone(pack)}><Play size={14} aria-hidden="true" />{tx({ ru: "Послушать", en: "Preview", kk: "Тыңдау" })}</button>
    </div>
    <div className="vv-notify-tones" role="group" aria-labelledby={title}>
      {SOUND_PACKS.map((id) => <button key={id} type="button" aria-pressed={pack === id} className="vv-notify-tone"
        onClick={() => { haptic("selection"); setSoundPack(id); }}
      >{tx(toneLabels[id])}</button>)}
    </div>
  </section>;
}

export function PushSettingsCard() {
  const [kind, setKind] = useState<"android" | "desktop" | "browser">();
  useEffect(() => {
    const detect = () => setKind(isApp() ? "android" : windowsShellFrom(navigator.userAgent, window.VvvionDesktop) ? "desktop" : "browser");
    detect();
    window.addEventListener("vvvion-app-ready", detect);
    window.addEventListener("vvvion-desktop-ready", detect);
    return () => {
      window.removeEventListener("vvvion-app-ready", detect);
      window.removeEventListener("vvvion-desktop-ready", detect);
    };
  }, []);
  if (kind === "android") return <AndroidPushSettingsCard />;
  if (kind === "browser") return <BrowserPushSettingsCard />;
  return null;
}

const browserSettingsUrl = "/api/push/settings?channel=browser";

async function browserSettings(action?: "status" | "enable" | "disable", subscription?: PushSubscription) {
  const data = subscription?.toJSON();
  const response = await fetch(browserSettingsUrl, {
    method: action ? "PUT" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: headers(),
    body: action ? JSON.stringify({ action, endpoint: subscription?.endpoint, ...(action === "enable" ? data?.keys : {}) }) : undefined,
  });
  if (!response.ok) throw new Error("browser-push-settings");
  return (await response.json()) as { publicKey?: string | null; enabled?: boolean };
}

function browserKey(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

function BrowserPushSettingsCard() {
  const tx = useTx();
  const [key, setKey] = useState<string | null>();
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const busy = useRef(false);
  const allowedHere = window.isSecureContext && "Notification" in window && "serviceWorker" in navigator &&
    "PushManager" in window && /(?:Chrome|Chromium)\//.test(navigator.userAgent) && !/Edg\//.test(navigator.userAgent);
  useEffect(() => {
    if (!allowedHere) {
      setPermission("unsupported");
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      if (busy.current) return;
      const current = Notification.permission;
      setPermission(current);
      try {
        const config = await browserSettings();
        let enabled = false;
        if (config.publicKey && current === "granted") {
          const reg = await navigator.serviceWorker.getRegistration("/");
          const subscription = await reg?.pushManager.getSubscription();
          if (subscription) enabled = (await browserSettings("status", subscription)).enabled === true;
        }
        if (!cancelled && !busy.current) {
          setKey(config.publicKey || null);
          setActive(enabled);
          setError(false);
        }
      } catch {
        if (!cancelled && !busy.current) setError(true);
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { cancelled = true; window.removeEventListener("focus", refresh); };
  }, [allowedHere, attempt]);

  async function change() {
    if (!allowedHere || !key || busy.current) return;
    busy.current = true;
    setPending(true);
    setError(false);
    try {
      if (active) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const subscription = await reg?.pushManager.getSubscription();
        if (subscription) {
          await browserSettings("disable", subscription);
          await subscription.unsubscribe().catch(() => false);
        }
        for (const notice of await reg?.getNotifications().catch(() => []) ?? []) {
          if (notice.tag.startsWith("vvvion-browser:")) notice.close();
        }
        setActive(false);
        return;
      }
      // Ask from the original button gesture, before any network or worker await.
      const next = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      setPermission(next);
      if (next !== "granted") return;
      await navigator.serviceWorker.register("/sw.js");
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("worker-timeout")), 8000)),
      ]);
      const desiredKey = browserKey(key);
      let subscription = await reg.pushManager.getSubscription();
      const existingKey = subscription?.options.applicationServerKey;
      if (subscription && (!existingKey || new Uint8Array(existingKey).toString() !== desiredKey.toString())) {
        await subscription.unsubscribe();
        subscription = null;
      }
      const created = !subscription;
      subscription ??= await reg.pushManager.subscribe({ applicationServerKey: desiredKey, userVisibleOnly: true });
      try {
        if (!(await browserSettings("enable", subscription)).enabled) throw new Error("browser-push-enable");
      } catch (err) {
        if (created) await subscription.unsubscribe().catch(() => false);
        throw err;
      }
      setActive(true);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const headline = tx({ ru: "Уведомления браузера", en: "Browser notifications", kk: "Браузер хабарламалары" });
  let status = tx({ ru: "Выключены на этом сайте", en: "Off for this site", kk: "Бұл сайтта өшірулі" });
  if (permission === "unsupported") status = tx({ ru: "Откройте сайт в Chrome, чтобы подключить уведомления.", en: "Open this site in Chrome to enable notifications.", kk: "Хабарламаларды қосу үшін сайтты Chrome арқылы ашыңыз." });
  else if (permission === "denied") status = tx({ ru: "В Chrome откройте настройки этого сайта → «Уведомления» → «Разрешить», затем вернитесь сюда.", en: "In Chrome, open this site's settings → Notifications → Allow, then come back.", kk: "Chrome браузерінде осы сайттың баптауларын ашып, «Хабарламалар» → «Рұқсат беру» тармағын таңдаңыз." });
  else if (error) status = tx({ ru: "Не удалось настроить уведомления. Попробуйте ещё раз.", en: "Couldn’t set up notifications. Try again.", kk: "Хабарламалар бапталмады. Қайта көріңіз." });
  else if (key === null) status = tx({ ru: "Доставка браузерных уведомлений ещё не настроена на сервере.", en: "Browser delivery is not configured on the server yet.", kk: "Браузер хабарламаларын жеткізу серверде әлі бапталмаған." });
  else if (pending || key === undefined) status = tx({ ru: "Проверяем…", en: "Checking…", kk: "Тексерілуде…" });
  else if (active) status = tx({ ru: "Включены в этом браузере до выхода из аккаунта.", en: "On in this browser until you sign out.", kk: "Аккаунттан шыққанға дейін осы браузерде қосулы." });

  return <section className="vv-account-settings-group vv-notify-card">
    <NotificationTitle icon={Bell}
      title={headline}
      description={tx({
        ru: "Оповещения Chrome без текста сообщений. Действуют категории и тихие часы аккаунта.",
        en: "Chrome alerts without message previews. Your account's categories and quiet hours apply.",
        kk: "Хабарлама мәтіні көрсетілмейтін Chrome ескертулері. Аккаунт санаттары мен тыныш сағаттары қолданылады.",
      })}
    />
    <Group><div className="vv-notify-row vv-notify-device">
      <Bell size={17} className="vv-notify-row-icon" aria-hidden="true" />
      <p className="vv-notify-row-copy text-xs text-muted" role="status">{status}</p>
      {key && permission !== "unsupported" && (permission !== "denied" || active)
        ? <button type="button" className="vv-notify-preview" disabled={pending} onClick={() => { void change(); }}>
          {active ? tx({ ru: "Выключить", en: "Turn off", kk: "Өшіру" }) : tx({ ru: "Включить", en: "Turn on", kk: "Қосу" })}
        </button> : !key && error && permission !== "unsupported"
          ? <button type="button" className="vv-notify-preview" onClick={() => setAttempt(value => value + 1)}>
            {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
          </button> : null}
    </div></Group>
  </section>;
}

function AndroidPushSettingsCard() {
  const tx = useTx();
  const [settings, setSettings] = useState<PushSettings>(DEFAULTS);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const lastQuiet = useRef({ quietFrom: DEFAULTS.quietFrom, quietTo: DEFAULTS.quietTo });
  const ready = loadState === "ready";
  const [enabled, setEnabled] = useState(false);
  const [denials, setDenials] = useState(0);
  const [economy, setEconomy] = useState(false);
  const asked = useRef(false);

  useEffect(() => {
    let dead = false;
    void fetch("/api/push/settings", { credentials: "same-origin", headers: headers() })
      .then(async (res) => {
        if (!res.ok) throw new Error("push-settings");
        const data = (await res.json()) as Partial<PushSettings>;
        if (dead) return;
        const next = settingsFrom(data);
        setSettings(next);
        rememberPreview(next.preview);
        setLoadState("ready");
      })
      .catch(() => { if (!dead) setLoadState("error"); });
    return () => {
      dead = true;
    };
  }, [loadAttempt]);

  useEffect(() => {
    setEconomy(lowEndOn());
  }, []);

  useEffect(() => {
    setEnabled(appNotificationsEnabled());
    try {
      setDenials(Number(localStorage.getItem(DENIALS) || "0") || 0);
    } catch {
      /* private mode */
    }
    const onChange = (event: Event) => {
      const on = Boolean((event as CustomEvent<{ enabled?: boolean }>).detail?.enabled);
      setEnabled(on);
      if (on) {
        asked.current = false;
        try {
          localStorage.setItem(DENIALS, "0");
        } catch {
          /* ignore */
        }
        setDenials(0);
        return;
      }
      if (!asked.current) return;
      asked.current = false;
      setDenials((current) => {
        const next = current + 1;
        try {
          localStorage.setItem(DENIALS, String(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    };
    const refresh = () => setEnabled(appNotificationsEnabled());
    window.addEventListener("vvvion-app-ready", refresh);
    window.addEventListener("vvvion-app-notifications", onChange);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("vvvion-app-ready", refresh);
      window.removeEventListener("vvvion-app-notifications", onChange);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  async function save(change: Partial<PushSettings>) {
    if (!ready || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const prev = settings;
    const next = { ...settings, ...change };
    setSettings(next);
    rememberPreview(next.preview);
    try {
      const res = await fetch("/api/push/settings", {
        method: "PUT",
        credentials: "same-origin",
        headers: headers(),
        body: JSON.stringify(change),
      });
      if (!res.ok) throw new Error("Не сохранилось");
      const saved = settingsFrom((await res.json()) as PushSettings);
      setSettings(saved);
      rememberPreview(saved.preview);
    } catch {
      setSettings(prev);
      rememberPreview(prev.preview);
      toast.error(tx({ ru: "Не удалось сохранить уведомления", en: "Couldn’t save notifications", kk: "Хабарламалар сақталмады" }));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function ask() {
    asked.current = true;
    appAskNotifications();
  }

  const rows: { icon: LucideIcon; key: "messages" | "ai" | "subs" | "money" | "calendar" | "system" | "preview"; label: string; hint: string }[] = [
    {
      key: "messages", icon: MessageCircle,
      label: tx({ ru: "Сообщения", en: "Messages", kk: "Хабарламалар" }),
      hint: tx({ ru: "Личные и групповые", en: "Direct and groups", kk: "Жеке және топтық" }),
    },
    {
      key: "ai", icon: Sparkles,
      label: tx({ ru: "Ответы ИИ", en: "AI replies", kk: "ЖИ жауаптары" }),
      hint: tx({ ru: "Когда ответ дописан", en: "When a reply is ready", kk: "Жауап дайын болғанда" }),
    },
    {
      key: "subs", icon: CreditCard,
      label: tx({ ru: "Подписки", en: "Subscriptions", kk: "Жазылымдар" }),
      hint: tx({ ru: "MegaDisk, Премиум и Connect", en: "MegaDisk, Premium and Connect", kk: "MegaDisk, Премиум және Connect" }),
    },
    {
      key: "money", icon: WalletCards,
      label: tx({ ru: "Вубли и платежи", en: "Vubles and payments", kk: "Вубли және төлемдер" }),
      hint: tx({ ru: "Переводы и покупки", en: "Transfers and purchases", kk: "Аударымдар мен сатып алулар" }),
    },
    {
      key: "calendar", icon: CalendarDays,
      label: tx({ ru: "Календарь", en: "Calendar", kk: "Күнтізбе" }),
      hint: tx({ ru: "Напоминания о встречах", en: "Event reminders", kk: "Кездесу еске салулары" }),
    },
    {
      key: "system", icon: Newspaper,
      label: tx({ ru: "Новости проекта", en: "Project news", kk: "Жоба жаңалықтары" }),
      hint: tx({ ru: "Выключено, пока вы сами не включите", en: "Off until you turn it on", kk: "Өзіңіз қосқанша өшік" }),
    },
    {
      key: "preview", icon: Eye,
      label: tx({ ru: "Показывать текст сообщений", en: "Show message text", kk: "Хабарлама мәтінін көрсету" }),
      hint: tx({
        ru: "На заблокированном экране. Выключено — только «Новое сообщение»",
        en: "On the lock screen. Off means only “New message”",
        kk: "Құлыптаулы экранда. Өшірулі болса — тек «Жаңа хабарлама»",
      }),
    },
  ];

  const blocked = !ready || saving;
  const quiet = settings.quietFrom !== settings.quietTo;
  const osLabel = tx({ ru: "Настройки Android", en: "Android settings", kk: "Android баптаулары" });

  return <section className="vv-account-settings-group vv-notify-card">
    <NotificationTitle icon={Bell}
      title={tx({ ru: "Пуш-уведомления", en: "Push notifications", kk: "Пуш-хабарламалар" })}
      description={tx({ ru: "Уведомления от VVVion, когда приложение свёрнуто. Локальные напоминания настраиваются отдельно.", en: "Alerts from VVVion when the app is in the background. Local reminders are managed separately.", kk: "Қолданба фонда болғандағы VVVion хабарламалары. Жергілікті еске салулар бөлек бапталады." })}
    />
    <Group><div className="vv-notify-row vv-notify-device">
      <Bell size={17} className="vv-notify-row-icon" aria-hidden="true" />
      <span className="vv-notify-row-copy">
        <span className="block text-sm font-medium">{tx({ ru: "Разрешение Android", en: "Android permission", kk: "Android рұқсаты" })}</span>
        <span className="block text-xs text-muted">{enabled ? tx({ ru: "Разрешено", en: "Allowed", kk: "Рұқсат етілген" }) : tx({ ru: "Не разрешено", en: "Not allowed", kk: "Рұқсат етілмеген" })}</span>
      </span>
      <button type="button" className="vv-notify-preview" onClick={() => {
        if (enabled || denials >= 2) appOpenNotificationSettings();
        else ask();
      }}>
        {enabled || denials >= 2 ? osLabel : tx({ ru: "Разрешить", en: "Allow", kk: "Рұқсат беру" })}<ChevronRight size={15} aria-hidden="true" />
      </button>
    </div></Group>
    {loadState === "error" ? <div className="vv-notify-device-note flex items-center justify-between gap-2 text-sm" role="status">
      {tx({ ru: "Не удалось загрузить настройки", en: "Couldn’t load settings", kk: "Баптаулар жүктелмеді" })}
      <button type="button" className="vv-notify-preview" onClick={() => { setLoadState("loading"); setLoadAttempt(loadAttempt + 1); }}>
        {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
      </button>
    </div> : null}
    {loadState === "loading" || saving ? <p className="text-xs text-muted" role="status">
      {saving ? tx({ ru: "Сохраняю…", en: "Saving…", kk: "Сақталуда…" }) : tx({ ru: "Загружаю настройки…", en: "Loading settings…", kk: "Баптаулар жүктелуде…" })}
    </p> : null}
    <h4 className="vv-notify-caption">{tx({ ru: "О чём уведомлять", en: "Categories", kk: "Санаттар" })}</h4>
    <Group>
      {rows.filter(row => row.key !== "preview").map(({ key, ...row }) =>
        <ToggleRow key={key} {...row} on={settings[key]} inactive={blocked} onToggle={() => {
          haptic("light");
          void save({ [key]: !settings[key] });
        }} />
      )}
      <div className="vv-notify-row">
        <ShieldCheck size={17} className="vv-notify-row-icon" aria-hidden="true" />
        <span className="vv-notify-row-copy">
          <span className="block text-sm font-medium">{tx({ ru: "Безопасность", en: "Security", kk: "Қауіпсіздік" })}</span>
          <span className="block text-xs text-muted">{tx({ ru: "Пароль и входы. Всегда включено.", en: "Password and sign-ins. Always on.", kk: "Құпиясөз және кіру. Әрқашан қосулы." })}</span>
        </span>
        <LockKeyhole size={16} className="shrink-0 text-muted" aria-hidden="true" />
      </div>
    </Group>
    <h4 className="vv-notify-caption">{tx({ ru: "Время и приватность", en: "Schedule and privacy", kk: "Кесте және құпиялылық" })}</h4>
    <Group>
      {rows.filter(row => row.key === "preview").map(({ key, ...row }) =>
        <ToggleRow key={key} {...row} on={settings.preview} inactive={blocked} onToggle={() => {
          haptic("light");
          void save({ preview: !settings.preview });
        }} />
      )}
      <ToggleRow
        icon={Clock3}
        label={tx({ ru: "Тихие часы", en: "Quiet hours", kk: "Тыныш сағаттар" })}
        hint={tx({ ru: "Время Москвы (UTC+3). Важные уведомления о безопасности приходят всегда.", en: "Moscow time (UTC+3). Security alerts always come through.", kk: "Мәскеу уақыты (UTC+3). Қауіпсіздік хабарламалары әрқашан келеді." })}
        on={quiet}
        inactive={blocked}
        onToggle={() => {
          haptic("light");
          if (quiet) {
            lastQuiet.current = { quietFrom: settings.quietFrom, quietTo: settings.quietTo };
            void save({ quietTo: settings.quietFrom });
          } else {
            void save(lastQuiet.current);
          }
        }}
      />
      {quiet ? <div className="vv-notify-time">
        {([["quietFrom", tx({ ru: "С", en: "From", kk: "Басталуы" })], ["quietTo", tx({ ru: "До", en: "Until", kk: "Аяқталуы" })]] as const).map(([key, label]) =>
          <label key={key} className="min-w-0 text-xs text-muted">
            {label}
            <select
              className="field min-h-11 w-full"
              value={settings[key]}
              disabled={blocked}
              onChange={event => {
                const value = hour(event.target.value, settings[key]);
                const next = { quietFrom: settings.quietFrom, quietTo: settings.quietTo, [key]: value };
                if (next.quietFrom !== next.quietTo) lastQuiet.current = next;
                else lastQuiet.current = { quietFrom: settings.quietFrom, quietTo: settings.quietTo };
                haptic("light");
                void save({ [key]: value });
              }}
            >
              {Array.from({ length: 24 }, (_, value) => <option key={value} value={value}>{String(value).padStart(2, "0")}:00</option>)}
            </select>
          </label>
        )}
      </div> : null}
    </Group>
    <Group>
      <ToggleRow icon={Zap} on={economy}
        label={tx({ ru: "Меньше анимаций", en: "Lighter animations", kk: "Жеңіл анимация" })}
        hint={tx({ ru: "Для слабых устройств. Запоминается на неделю.", en: "For slower devices. Remembered for a week.", kk: "Баяу құрылғылар үшін. Бір апта есте сақталады." })}
        onToggle={() => {
          const next = !economy;
          setEconomy(next);
          applyLowEnd(next);
          haptic("light");
        }}
      />
    </Group>
  </section>;
}
