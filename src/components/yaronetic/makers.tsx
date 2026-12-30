import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, AudioLines, CalendarDays, Clapperboard, CloudSun, FolderKanban, type LucideIcon } from "lucide-react";
import { getBearerToken } from "@/lib/auth/client";
import { cross } from "@/lib/fx/desk";
import { loadFxDesk } from "@/lib/fx/service";
import { useLang, useTx } from "@/lib/lang";
import type { ServiceView } from "@/lib/service-view";
import { uiLocale } from "@/lib/ui-format";
import { loadWeather } from "@/lib/weather/service";
import "./connect.css";
import "./main-menu.css";

/** The three places where something is made. They open the services and wait on the empty chat, as in the app. */
export function Makers({ onVoice }: { onVoice: () => void }) {
  const lang = useLang();
  const tx = useTx();
  const search = lang === "ru" ? {} : { lang };
  return (
    <nav className="sv-makers" aria-label={tx({ ru: "Главные инструменты", en: "Main tools", kk: "Негізгі құралдар" })}>
      <Link to="/projects" search={search} className="press" data-hue="violet"><FolderKanban aria-hidden="true" /><b>{tx({ ru: "Проекты", en: "Projects", kk: "Жобалар" })}</b><span>{tx({ ru: "Сайты и документы", en: "Sites and documents", kk: "Сайттар мен құжаттар" })}</span></Link>
      <Link to="/studio" search={search} className="press" data-hue="rose"><Clapperboard aria-hidden="true" /><b>Video Studio</b><span>{tx({ ru: "Видео и раскадровки", en: "Videos and storyboards", kk: "Видео мен сториборд" })}</span></Link>
      <button type="button" className="press" data-hue="green" onClick={onVoice}><AudioLines aria-hidden="true" /><b>Voice Studio</b><span>{tx({ ru: "Озвучка и свой голос", en: "Speech and your voice", kk: "Дыбыстау және өз дауысыңыз" })}</span></button>
    </nav>
  );
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
type Next = { title: string; at: number };

async function nearest(signal: AbortSignal): Promise<Next | null> {
  const token = getBearerToken(), now = Date.now();
  const query = new URLSearchParams({ from: new Date(now).toISOString(), to: new Date(now + WEEK).toISOString() });
  const answer = await fetch(`/api/calendar/events?${query}`, { credentials: "same-origin", signal, headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!answer.ok) throw new Error("calendar");
  const { events } = await answer.json() as { events?: { title?: unknown; startsAt?: unknown }[] };
  const ahead = (events ?? []).map((row) => ({ title: typeof row.title === "string" ? row.title : "", at: Date.parse(String(row.startsAt)) })).filter((row) => row.at >= now);
  return ahead.sort((a, b) => a.at - b.at)[0] ?? null;
}

/** The day in one line: the weather, the dollar and the nearest event. Each part leads to its own screen and stands without the others. */
export function TodayStrip({ onOpen }: { onOpen: (id: ServiceView) => void }) {
  const lang = useLang();
  const tx = useTx();
  // undefined: on the way; null: there is nothing or it did not come.
  const [sky, setSky] = useState<{ temp: string; city: string } | null>(), [dollar, setDollar] = useState<number | null>(), [next, setNext] = useState<Next | null>();
  const [free, setFree] = useState(false);
  useEffect(() => {
    const stop = new AbortController(), live = () => !stop.signal.aborted;
    void loadWeather().then((rows) => { if (live()) setSky(rows[0]?.hours.length ? { temp: `${rows[0].temp}°`, city: rows[0].city } : null); }, () => { if (live()) setSky(null); });
    void loadFxDesk().then((desk) => { if (live()) setDollar(cross(desk.days.at(-1)?.rates, "USD", "RUB")); }, () => { if (live()) setDollar(null); });
    void nearest(stop.signal).then((row) => { if (live()) { setNext(row); setFree(!row); } }, () => { if (live()) setNext(null); });
    return () => stop.abort();
  }, []);
  const locale = uiLocale(lang);
  const wait = (value: unknown) => value === undefined ? "…" : "—";
  const today = next && new Date(next.at).toDateString() === new Date().toDateString();
  const when = next ? new Intl.DateTimeFormat(locale, today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }).format(next.at) : free ? tx({ ru: "Нет дел", en: "Free", kk: "Іс жоқ" }) : wait(next);
  const parts: [ServiceView, LucideIcon, string, string][] = [
    ["weather", CloudSun, sky?.temp ?? wait(sky), sky?.city || tx({ ru: "Погода", en: "Weather", kk: "Ауа райы" })],
    ["fx", ArrowLeftRight, dollar ? `${dollar.toLocaleString(locale, { maximumFractionDigits: 2 })} ₽` : wait(dollar), tx({ ru: "за доллар", en: "per dollar", kk: "доллар үшін" })],
    ["calendar", CalendarDays, when, next?.title || tx({ ru: "Календарь", en: "Calendar", kk: "Күнтізбе" })],
  ];
  return (
    <div className="mm-today">
      {parts.map(([id, Icon, value, note]) => (
        <button key={id} type="button" className="press" onClick={() => onOpen(id)}><b><Icon aria-hidden="true" />{value}</b><small>{note}</small></button>
      ))}
    </div>
  );
}
