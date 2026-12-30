import * as Popover from "@radix-ui/react-popover";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Plus, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { pushBackLayer } from "@/lib/app-back";
import { useLang, useTx } from "@/lib/lang";
import { getMyChatQuota, type ChatUsage } from "@/lib/social/limits";
import { spentShare } from "@/lib/social/limit-share";
import { uiLocale } from "@/lib/ui-format";
import "./limit-ring.css";

/** The phone and the desktop rows of the composer both hold a ring; they share one answer of the server. */
let known: { owner: string; usage: ChatUsage | null } = { owner: "", usage: null };
let asking: Promise<void> | null = null;
let askedAt = 0;
const heard = new Set<() => void>();
const listen = (run: () => void) => { heard.add(run); return () => { heard.delete(run); }; };
function put(owner: string, usage: ChatUsage | null) { known = { owner, usage }; for (const run of heard) run(); }

function refresh(owner: string, rest = 0) {
  if (known.owner !== owner) { put(owner, null); asking = null; askedAt = 0; }
  if (asking || Date.now() - askedAt < rest) return;
  askedAt = Date.now();
  const current = getMyChatQuota()
    .then((usage) => { if (known.owner === owner) put(owner, usage); })
    .catch(() => undefined)
    .finally(() => { if (asking === current) asking = null; });
  asking = current;
}

function Ring({ share, size }: { share: number; size: number }) {
  const width = size > 40 ? 3.2 : 4;
  const radius = 18 - width / 2;
  const length = 2 * Math.PI * radius;
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true" className="lr-ring" data-state={share >= 1 ? "over" : share >= 0.8 ? "near" : undefined}>
      <circle cx="18" cy="18" r={radius} strokeWidth={width} className="lr-track" />
      {share > 0 ? <circle cx="18" cy="18" r={radius} strokeWidth={width} className="lr-value" strokeDasharray={`${Math.max(0.03, Math.min(1, share)) * length} ${length}`} /> : null}
    </svg>
  );
}

export function LimitRing({ userId, busy }: { userId: string; busy: boolean }) {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [open, setOpen] = useState(false);
  const state = useSyncExternalStore(listen, () => known, () => known);
  const usage = state.owner === userId ? state.usage : null;

  // After every answer, and when the person comes back to the page.
  useEffect(() => {
    if (busy) return;
    refresh(userId, 1_500);
    const later = window.setTimeout(() => refresh(userId, 1_500), 4_000);
    return () => window.clearTimeout(later);
  }, [busy, userId]);
  useEffect(() => {
    const now = () => refresh(userId);
    const back = () => { if (!document.hidden) refresh(userId, 60_000); };
    window.addEventListener("vv-wallet-refresh", now);
    window.addEventListener("vv-premium-refresh", now);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("vv-wallet-refresh", now);
      window.removeEventListener("vv-premium-refresh", now);
      document.removeEventListener("visibilitychange", back);
    };
  }, [userId]);
  useEffect(() => (open ? pushBackLayer(() => setOpen(false)) : undefined), [open]);

  const share = usage ? spentShare(usage) : null;
  if (!usage || share === null) return null;
  const percent = Math.min(100, Math.round(share * 100));
  const number = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const clock = (at: number) => new Intl.DateTimeFormat(locale, { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(at);
  const title = tx({ ru: "Лимиты ИИ", en: "AI limits", kk: "ЖИ лимиттері" });
  const rows = [
    { key: "requests", name: tx({ ru: "Запросы", en: "Requests", kk: "Сұраулар" }), ...usage.requests },
    { key: "tokens", name: tx({ ru: "Токены", en: "Tokens", kk: "Токендер" }), ...usage.tokens },
  ];
  const spent = tx({ ru: `использовано ${percent}%`, en: `${percent}% used`, kk: `${percent}% пайдаланылды` });
  return (
    <Popover.Root open={open} onOpenChange={(next) => { if (next) refresh(userId); setOpen(next); }}>
      <Popover.Trigger asChild>
        <button type="button" className="press lr-button" aria-label={`${title}: ${spent}`} title={`${title}: ${percent}%`}><Ring share={share} size={22} /></button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="lr-panel" side="top" align="end" sideOffset={12} collisionPadding={12} aria-label={title}>
          <header>
            <Ring share={share} size={52} />
            <div>
              <h2>{title}</h2>
              <p>{usage.premium ? "Premium" : "Free"} · {spent}</p>
            </div>
            <Popover.Close asChild><button type="button" className="press lr-close" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X aria-hidden="true" /></button></Popover.Close>
          </header>
          <dl>
            {rows.map((row) => (
              <div key={row.key}>
                <dt>{row.name}</dt>
                <dd>{row.limit === null ? tx({ ru: "без лимита", en: "no limit", kk: "лимитсіз" }) : `${number.format(row.used)} / ${number.format(row.limit)}`}</dd>
                {row.limit !== null ? <span className="lr-bar" aria-hidden="true"><i style={{ inlineSize: `${row.limit > 0 ? Math.min(100, (row.used / row.limit) * 100) : 100}%` }} /></span> : null}
              </div>
            ))}
          </dl>
          <p className="lr-note">
            {tx({ ru: "Считаются последние 24 часа, поэтому лимит возвращается постепенно.", en: "The last 24 hours are counted, so the limit comes back gradually.", kk: "Соңғы 24 сағат есептеледі, сондықтан лимит біртіндеп қайтады." })}
            {usage.freesAt ? ` ${tx({ ru: "Первая часть вернётся", en: "The first part returns", kk: "Бірінші бөлігі қайтады" })}: ${clock(usage.freesAt)}.` : ""}
            {usage.boostUntil ? ` ${tx({ ru: "Купленный пакет действует до", en: "Your pack lasts until", kk: "Сатып алынған топтама мерзімі" })}: ${clock(usage.boostUntil)}.` : ""}
          </p>
          <div className="lr-links">
            <Link to="/" search={(prev) => ({ ...prev, place: "shop", s: "ai" })} className="press" onClick={() => setOpen(false)}><Plus aria-hidden="true" />{tx({ ru: "Докупить", en: "Get more", kk: "Қосып алу" })}</Link>
            {!usage.premium ? <Link to="/" search={(prev) => ({ ...prev, place: "shop", s: "subs" })} className="press" onClick={() => setOpen(false)}>Premium<ArrowUpRight aria-hidden="true" /></Link> : null}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
