import { useEffect, useReducer, useRef, useState, type ComponentType } from "react";
import { ChevronLeft, Flag, Flame, Gift, RotateCw, Sparkles, Trophy } from "lucide-react";
import { closeRun, openRun, type Reward, type RunResult } from "@/lib/games/arena.fn";
import { DAILY_TRIES, nextTier } from "@/lib/games/rewards";
import { createRun, type Run, type RunGame } from "@/lib/games/run";
import { haptic } from "@/lib/haptic";
import { useLang, useTx } from "@/lib/lang";
import { isNetworkError } from "@/lib/load-error";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { leaguePoints, uiLocale } from "@/lib/ui-format";
import { BlocksBoard, GardenBoard, MineBoard, SlideBoard, SnakeBoard, TilesBoard, type BoardProps } from "./arena-boards";
import { GAME_TEXT } from "./arena-text";
import { Spinner } from "./spinner";
import { VubleIcon } from "./vuble-coin";
import "./arena.css";

const BOARDS = { snake: SnakeBoard, tiles: TilesBoard, garden: GardenBoard, blocks: BlocksBoard, mine: MineBoard, slide: SlideBoard } as unknown as Record<RunGame, ComponentType<BoardProps<RunGame>>>;
type Phase = "ready" | "opening" | "play" | "checking" | "done";
const freshSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

export function ArenaGame({ game, daily = false, triesLeft = DAILY_TRIES, onBack, onDone, chime }: {
  game: RunGame; daily?: boolean; triesLeft?: number; onBack: () => void; onDone: (result: RunResult) => void; chime: () => void;
}) {
  const tx = useTx();
  const lang = useLang();
  const n = (value: number) => value.toLocaleString(uiLocale(lang));
  const text = GAME_TEXT[game];
  // The same still board on the server and on the first paint.
  const run = useRef<Run>(createRun(game, 1));
  const id = useRef<string | null>(null);
  const phase = useRef<Phase>("ready");
  const [, draw] = useReducer((value: number) => value + 1, 0);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(triesLeft);
  const alive = useRef(true);
  const go = (next: Phase) => { phase.current = next; if (alive.current) draw(); };
  const say = (err: unknown) => localizeKnownUiError(err, lang) ?? (err instanceof Error && !isNetworkError(err) ? err.message : tx({ ru: "Нет связи с сервером", en: "No connection to the server", kk: "Сервермен байланыс жоқ" }));

  async function start() {
    if (phase.current === "opening" || phase.current === "checking") return;
    setResult(null);
    setError(null);
    go("opening");
    try {
      const open = await openRun({ data: daily ? { daily: true } : { daily: false, game } });
      if (!alive.current) return;
      id.current = open.id;
      run.current = createRun(open.game, open.seed);
      if (daily) setTries((value) => Math.max(0, value - 1));
    } catch (err) {
      if (!alive.current) return;
      if (daily) { setError(say(err)); go("ready"); return; }
      // Playing is still possible, only without the prize.
      id.current = null;
      run.current = createRun(game, freshSeed());
      setError(tx({ ru: "Играем без наград: сервер сейчас не отвечает.", en: "Playing without prizes: the server is not answering.", kk: "Сыйақысыз ойнаймыз: сервер жауап бермей тұр." }));
    }
    go("play");
  }
  async function finish() {
    if (!run.current.log && !run.current.over) { go("ready"); return; }
    if (!id.current) { go("done"); return; }
    go("checking");
    setError(null);
    try {
      const done = await closeRun({ data: { id: id.current, log: run.current.log } });
      id.current = null;
      onDone(done);
      if (!alive.current) return;
      setResult(done);
      setTries(done.view.triesLeft);
      if (done.rewards.length) { chime(); haptic("success"); }
    } catch (err) {
      if (alive.current) setError(say(err));
    }
    go("done");
  }
  function play(move: string): boolean {
    if (phase.current !== "play" || !run.current.play(move)) return false;
    draw();
    if (run.current.over) void finish();
    return true;
  }
  // Leaving mid-round still counts what was scored.
  const leave = useRef(() => {});
  leave.current = () => {
    if (phase.current !== "play" || !id.current || !run.current.score) return;
    void closeRun({ data: { id: id.current, log: run.current.log } }).then(onDone, () => undefined);
    id.current = null;
  };
  useEffect(() => { alive.current = true; return () => { leave.current(); alive.current = false; }; }, []);

  const now = phase.current;
  const live = now === "play";
  const Board = BOARDS[game];
  const score = run.current.score;
  const aim = nextTier(game, score);
  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={tx(text.name)} data-arena-game={game}>
      <header className="flex items-center gap-2 px-3 pt-3">
        <button type="button" onClick={onBack} aria-label={tx({ ru: "К списку игр", en: "Back to games", kk: "Ойындар тізіміне" })} className="press grid size-11 shrink-0 place-items-center rounded-2xl text-muted"><ChevronLeft className="size-5" aria-hidden /></button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-serif text-2xl tracking-tight">{tx(text.name)}</h2>
          {daily ? <p className="text-xs text-muted">{tx({ ru: "Забег дня", en: "Run of the day", kk: "Күн жарысы" })} · {tx({ ru: "осталось попыток", en: "tries left", kk: "қалған әрекет" })}: {tries}</p> : null}
        </div>
        {live ? <button type="button" onClick={() => void finish()} className="press inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm"><Flag className="size-4" aria-hidden />{tx({ ru: "Завершить", en: "Finish", kk: "Аяқтау" })}</button> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-2">
        <div className="mx-auto max-w-md">
          <div className="mb-3 flex items-end justify-between gap-3">
            <p className="text-sm text-muted">{tx(text.unit)}<b className="block font-serif text-3xl leading-none font-normal tracking-tight text-fg tabular-nums" data-arena-score>{n(score)}</b></p>
            {live && id.current && aim ? <p className="text-right text-xs text-muted">{game === "mine" || game === "slide" ? tx({ ru: "За победу", en: "For a win", kk: "Жеңіс үшін" }) : <>{tx({ ru: "До награды", en: "To the prize", kk: "Сыйақыға дейін" })}: {n(aim.score - score)}</>}<span className="mt-0.5 flex items-center justify-end gap-1 font-semibold text-fg"><VubleIcon className="size-3.5 text-accent" />+{aim.pay}</span></p> : null}
          </div>
          {live && id.current && aim && game !== "mine" && game !== "slide" ? <div className="ar-aim" role="progressbar" aria-label={tx({ ru: "До награды", en: "To the prize", kk: "Сыйақыға дейін" })} aria-valuemin={0} aria-valuemax={aim.score} aria-valuenow={score}><i style={{ inlineSize: `${Math.min(100, (score / aim.score) * 100)}%` }} /></div> : null}
          <div className="relative" data-veiled={now === "ready" || now === "opening" || undefined}>
            <Board state={run.current.state} live={live} play={play} />
            {now === "ready" || now === "opening" ? (
              <div className="ar-cover">
                <p className="max-w-[17rem] text-sm leading-relaxed">{tx(text.help)}{game === "garden" ? " " + tx({ ru: "Первой награды обычно хватает к 8–10 ходу.", en: "The first prize usually comes by move 8–10.", kk: "Алғашқы сыйақы әдетте 8–10 жүріске дейін келеді." }) : ""}</p>
                <button type="button" disabled={now === "opening" || (daily && !tries)} onClick={() => void start()} className="press inline-flex min-h-12 items-center gap-2 rounded-2xl bg-accent px-6 font-semibold text-accent-fg disabled:opacity-50">
                  {now === "opening" ? <Spinner /> : null}{daily && !tries ? tx({ ru: "Новый забег завтра", en: "A new run tomorrow", kk: "Жаңа жарыс ертең" }) : tx({ ru: "Начать", en: "Start", kk: "Бастау" })}
                </button>
              </div>
            ) : null}
          </div>
          {error ? <p role="alert" className="mt-3 text-center text-sm text-danger">{error}</p> : null}
          {now === "checking" ? <p role="status" className="mt-4 flex items-center justify-center gap-2 text-sm text-muted"><Spinner />{tx({ ru: "Сервер проверяет раунд…", en: "The server is checking the round…", kk: "Сервер кезеңді тексеруде…" })}</p> : null}
          {now === "done" ? (
            <div className="ar-result" role="status">
              <p className="font-serif text-2xl tracking-tight">{run.current.won ? tx({ ru: "Победа!", en: "You won!", kk: "Жеңіс!" }) : result?.best ? tx({ ru: "Лучший результат дня", en: "Your best today", kk: "Күннің үздік нәтижесі" }) : tx({ ru: "Раунд завершён", en: "Round complete", kk: "Кезең аяқталды" })}</p>
              {result ? <Rewards result={result} /> : null}
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {error && id.current ? <button type="button" className="press min-h-11 rounded-2xl bg-accent px-4 text-sm font-semibold text-accent-fg" onClick={() => void finish()}>{tx({ ru: "Отправить ещё раз", en: "Send again", kk: "Қайта жіберу" })}</button> : null}
                {!daily || tries ? <button type="button" className="press inline-flex min-h-11 items-center gap-2 rounded-2xl border border-line px-4 text-sm font-medium" onClick={() => void start()}><RotateCw className="size-4" aria-hidden />{tx({ ru: "Ещё раз", en: "Play again", kk: "Тағы да" })}</button> : null}
                <button type="button" className="press min-h-11 rounded-2xl px-4 text-sm text-muted" onClick={onBack}>{tx({ ru: "К играм", en: "All games", kk: "Ойындарға" })}</button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Rewards({ result }: { result: RunResult }) {
  const tx = useTx();
  const lang = useLang();
  const label = (item: Reward) => item.kind === "run" ? tx({ ru: "за раунд", en: "for the round", kk: "кезең үшін" })
    : item.kind === "streak" ? tx({ ru: `серия: ${result.view.streak.days} дн.`, en: `${result.view.streak.days}-day streak`, kk: `қатарынан ${result.view.streak.days} күн` })
    : tx({ ru: "задание дня", en: "daily quest", kk: "күн тапсырмасы" });
  const place = result.view.today.find((row) => row.me)?.place;
  return <>
    {result.points !== null ? <p className="mt-1 text-sm text-muted"><b className="text-fg">{leaguePoints(result.points, lang)}</b>{place ? <> · {tx({ ru: "место сегодня", en: "place today", kk: "бүгінгі орын" })}: <b className="text-fg">{place}</b></> : null}</p> : null}
    {result.rewards.length ? <ul className="mt-3 grid gap-2">{result.rewards.map((item, i) => {
      const Icon = item.kind === "streak" ? Flame : item.kind === "quest" ? Gift : item.kind === "league" ? Trophy : Sparkles;
      return <li key={i} className="ar-reward" style={{ animationDelay: `${i * 90}ms` }}><Icon className="size-4 text-accent" aria-hidden /><span className="flex-1 text-left">{label(item)}</span><b className="flex items-center gap-1 tabular-nums"><VubleIcon className="size-4 text-accent" />+{item.amount}</b></li>;
    })}</ul> : <p className="mt-2 text-sm text-muted">{result.capped ? tx({ ru: "Награды за последние 24 часа уже получены. Играть можно дальше.", en: "You already got the prizes of the last 24 hours. You can keep playing.", kk: "Соңғы 24 сағаттың сыйақысы алынды. Ойнай беруге болады." }) : tx({ ru: "До награды немного не хватило.", en: "Just short of a prize.", kk: "Сыйақыға сәл жетпеді." })}</p>}
  </>;
}
