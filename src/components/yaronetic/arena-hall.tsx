import { useState } from "react";
import { Check, ChevronRight, Flame, Snowflake, Timer, Trophy } from "lucide-react";
import { toast } from "sonner";
import { PersonFace } from "@/components/yaronetic/person-face";
import { takeLeaguePrize, type ArenaView, type Leader } from "@/lib/games/arena.fn";
import { DAILY_GOALS, DAILY_TRIES, LEAGUE_MIN_PLAYERS, LEAGUE_PAYS, STREAK_PAYS, type QuestId } from "@/lib/games/rewards";
import { haptic } from "@/lib/haptic";
import { useLang, useTx } from "@/lib/lang";
import { leaguePoints, uiLocale } from "@/lib/ui-format";
import { cn } from "@/lib/utils";
import { GAME_TEXT } from "./arena-text";
import { VubleIcon } from "./vuble-coin";
import "./arena.css";

function useLeft() {
  const tx = useTx();
  return (until: number) => {
    const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
    const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60);
    if (days) return tx({ ru: `${days} дн. ${hours} ч`, en: `${days} d ${hours} h`, kk: `${days} күн ${hours} сағ` });
    return hours ? tx({ ru: `${hours} ч ${minutes % 60} мин`, en: `${hours} h ${minutes % 60} min`, kk: `${hours} сағ ${minutes % 60} мин` }) : tx({ ru: `${minutes} мин`, en: `${minutes} min`, kk: `${minutes} мин` });
  };
}

export function ArenaHall({ view, onView, onPlay }: { view: ArenaView; onView: (view: ArenaView) => void; onPlay: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const n = (value: number) => value.toLocaleString(uiLocale(lang));
  const left = useLeft();
  const [table, setTable] = useState<"today" | "week">("today");
  const [busy, setBusy] = useState(false);
  const quest: Record<QuestId, string> = {
    daily: tx({ ru: "Сыграть забег дня", en: "Play the run of the day", kk: "Күн жарысын ойнау" }),
    variety: tx({ ru: "Сыграть в две разные игры", en: "Play two different games", kk: "Екі түрлі ойын ойнау" }),
    points: tx({ ru: "Набрать 60 очков лиги за забег", en: "Score 60 league points in a run", kk: "Жарыста 60 лига ұпайын жинау" }),
  };
  const { streak } = view;
  // The seven steps around the current one; the next reward is outlined.
  const step = streak.doneToday ? (streak.days - 1) % 7 : streak.days % 7;

  async function take() {
    setBusy(true);
    try {
      const amount = view.prize?.amount ?? 0;
      onView(await takeLeaguePrize());
      haptic("success");
      toast.success(tx({ ru: `Приз лиги: +${amount} вублей`, en: `League prize: +${amount} Vubli`, kk: `Лига жүлдесі: +${amount} вубль` }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tx({ ru: "Не получилось", en: "That did not work", kk: "Болмады" }));
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-4 grid gap-3 lg:grid-cols-2" data-arena-hall>
      <section className="ar-daily" aria-label={tx({ ru: "Забег дня", en: "Run of the day", kk: "Күн жарысы" })}>
        <div>
          <p className="flex items-center gap-1.5 text-xs opacity-80"><Timer className="size-3.5" aria-hidden />{tx({ ru: "Забег дня · новый через", en: "Run of the day · next in", kk: "Күн жарысы · келесісіне" })} {left(view.endsAt)}</p>
          <h3 className="mt-1 font-serif text-3xl tracking-tight">{tx(GAME_TEXT[view.game].name)}</h3>
          <p className="mt-1 max-w-[19rem] text-sm leading-relaxed opacity-85">{tx({ ru: "Одно и то же поле для всех. В зачёт идёт лучшая попытка.", en: "The same board for everyone. Your best try counts.", kk: "Бәріне бірдей алаң. Ең үздік әрекет есептеледі." })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <button type="button" className="press ar-go inline-flex items-center gap-1" disabled={!view.triesLeft} onClick={onPlay}>{view.triesLeft ? tx({ ru: "Играть", en: "Play", kk: "Ойнау" }) : tx({ ru: "До завтра", en: "Until tomorrow", kk: "Ертеңге дейін" })}{view.triesLeft ? <ChevronRight className="size-4" aria-hidden /> : null}</button>
          <p className="text-sm">{tx({ ru: "Попытки", en: "Tries", kk: "Әрекет" })}: <b>{view.triesLeft}</b> / {DAILY_TRIES}<span className="block opacity-85">{view.best === null ? <>{tx({ ru: "Цель", en: "Goal", kk: "Мақсат" })}: {n(DAILY_GOALS[view.game])}</> : <>{tx({ ru: "Ваш рекорд", en: "Your best", kk: "Рекордыңыз" })}: <b>{n(view.best)}</b> · {leaguePoints(view.points, lang)}</>}</span></p>
        </div>
      </section>

      <section className="rounded-[1.75rem] border border-line bg-elev p-4" aria-label={tx({ ru: "Серия и задания", en: "Streak and quests", kk: "Серия мен тапсырмалар" })}>
        <div className="flex items-center gap-2">
          <Flame className={cn("size-5", streak.days ? "text-accent" : "text-faint")} aria-hidden />
          <h3 className="flex-1 text-sm font-semibold">{streak.days ? tx({ ru: `Серия: ${streak.days} дн.`, en: `${streak.days}-day streak`, kk: `Қатарынан ${streak.days} күн` }) : tx({ ru: "Начните серию сегодня", en: "Start a streak today", kk: "Серияны бүгін бастаңыз" })}</h3>
          {streak.freezes ? <span className="inline-flex items-center gap-1 text-xs text-muted" title={tx({ ru: "Заморозка сохранит серию, если пропустите день", en: "A freeze saves the streak if you miss a day", kk: "Бір күн өткізіп алсаңыз, мұздату серияны сақтайды" })}><Snowflake className="size-3.5" aria-hidden />{tx({ ru: "заморозок", en: "freezes", kk: "мұздату" })}: {streak.freezes}</span> : null}
        </div>
        <ol className="ar-week mt-3">{STREAK_PAYS.map((pay, i) => {
          const on = streak.doneToday ? i <= step : i < step;
          return <li key={i} data-on={on || undefined} data-next={(!streak.doneToday && i === step) || undefined}>{on ? <Check className="size-4 text-accent" aria-hidden /> : <VubleIcon className="size-4" />}<b>+{pay}</b></li>;
        })}</ol>
        <ul className="mt-3">{view.quests.map((item) => <li key={item.id} className="ar-quest">
          <span className={cn("grid size-6 place-items-center rounded-full border", item.done ? "border-accent bg-accent text-accent-fg" : "border-line-strong")}>{item.done ? <Check className="size-3.5" aria-hidden /> : null}</span>
          <span>{quest[item.id]}</span><b className="inline-flex items-center gap-1 tabular-nums"><VubleIcon className="size-3.5 text-accent" />+{item.pay}</b>
          <span className="ar-bar" role="progressbar" aria-label={quest[item.id]} aria-valuemin={0} aria-valuemax={item.goal} aria-valuenow={item.now}><i style={{ inlineSize: `${(item.now / item.goal) * 100}%` }} /></span>
        </li>)}</ul>
      </section>

      <section className="rounded-[1.75rem] border border-line bg-elev p-4 lg:col-span-2" aria-label={tx({ ru: "Лига", en: "League", kk: "Лига" })}>
        <div className="flex flex-wrap items-center gap-2">
          <Trophy className="size-5 text-accent" aria-hidden />
          <h3 className="flex-1 text-sm font-semibold">{tx({ ru: "Лига недели", en: "Weekly league", kk: "Апта лигасы" })}</h3>
          <div className="flex rounded-xl bg-subtle p-1 text-xs">{(["today", "week"] as const).map((key) => <button key={key} type="button" aria-pressed={table === key} className={cn("press min-h-9 rounded-lg px-3", table === key ? "bg-elev font-semibold shadow-sm" : "text-muted")} onClick={() => setTable(key)}>{key === "today" ? tx({ ru: "Сегодня", en: "Today", kk: "Бүгін" }) : tx({ ru: "Неделя", en: "Week", kk: "Апта" })}</button>)}</div>
        </div>
        {view.prize ? <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-accent/12 p-3 text-sm"><span className="flex-1">{tx({ ru: `Прошлая неделя: ${view.prize.place} место. Приз ${view.prize.amount} вублей.`, en: `Last week: place ${view.prize.place}. Your prize is ${view.prize.amount} Vubli.`, kk: `Өткен апта: ${view.prize.place}-орын. Жүлде ${view.prize.amount} вубль.` })}</span><button type="button" disabled={busy} className="press min-h-11 rounded-xl bg-accent px-4 font-semibold text-accent-fg disabled:opacity-50" onClick={() => void take()}>{tx({ ru: "Забрать", en: "Take it", kk: "Алу" })}</button></div> : null}
        <p className="mt-3 flex justify-between px-1 text-xs text-muted"><span>{tx({ ru: "Игрок", en: "Player", kk: "Ойыншы" })}</span><span>{table === "today" ? tx({ ru: "Счёт забега", en: "Run score", kk: "Жарыс есебі" }) : tx({ ru: "Очки лиги", en: "League points", kk: "Лига ұпайы" })}</span></p>
        <Table rows={view[table]} n={n} />
        <p className="mt-3 text-xs leading-relaxed text-muted">{tx({
          ru: `Очки забегов складываются за неделю, до итогов ${left(view.weekEndsAt)}. Призы: ${LEAGUE_PAYS.slice(0, 3).join(", ")} вублей, места 4–10 — по ${LEAGUE_PAYS[3]}. Нужно хотя бы ${LEAGUE_MIN_PLAYERS} участника.`,
          en: `Run points add up over the week; ${left(view.weekEndsAt)} to go. Prizes: ${LEAGUE_PAYS.slice(0, 3).join(", ")} Vubli, places 4–10 get ${LEAGUE_PAYS[3]}. At least ${LEAGUE_MIN_PLAYERS} players are needed.`,
          kk: `Жарыс ұпайлары апта бойы қосылады, қорытындыға ${left(view.weekEndsAt)}. Жүлде: ${LEAGUE_PAYS.slice(0, 3).join(", ")} вубль, 4–10 орын — ${LEAGUE_PAYS[3]}. Кемінде ${LEAGUE_MIN_PLAYERS} қатысушы керек.`,
        })}</p>
      </section>
    </div>
  );
}

function Table({ rows, n }: { rows: Leader[]; n: (value: number) => string }) {
  const tx = useTx();
  if (!rows.length) return <p className="mt-3 rounded-2xl bg-subtle p-4 text-center text-sm text-muted">{tx({ ru: "Пока никто не сыграл. Станьте первым.", en: "Nobody has played yet. Be the first.", kk: "Әзірге ешкім ойнаған жоқ. Бірінші болыңыз." })}</p>;
  return <ol className="mt-3">{rows.map((row) => <li key={row.id} className="ar-leader" data-me={row.me || undefined}>
    <b className={cn("text-center tabular-nums", row.place <= 3 ? "text-accent" : "text-muted")}>{row.place}</b>
    <PersonFace name={row.name} image={row.image} size={32} userId={row.id} />
    <span className="min-w-0 truncate">{row.name}{row.me ? <span className="text-muted"> · {tx({ ru: "вы", en: "you", kk: "сіз" })}</span> : null}</span>
    <b className="tabular-nums">{n(row.score)}</b>
  </li>)}</ol>;
}
