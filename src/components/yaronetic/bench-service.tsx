import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Activity, ArrowUpRight, ChartNoAxesColumnIncreasing, Check, ChevronLeft, FlaskConical, Layers3, Search, X } from "lucide-react";
import { useLang } from "@/lib/lang";
import { benchContext, benchRating, benchRelease, compareBenchRating, ratingSourceLabel, type RatingMode } from "@/lib/ai/bench-rating";
import type { AiBenchModel, AiBenchScore } from "@/lib/ai/bench-types";
import { useAiBenchCatalog } from "@/lib/ai/use-bench-catalog";
import { PageLoader } from "./page-loader";

const copy = {
  ru: { back: "Сервисы", heading: "Модели под микроскопом", intro: "Сравнивайте возможности, контекст и результаты тестов моделей, доступных в VVVion.", models: "В каталоге", matched: "Есть данные", tests: "Разных тестов", loading: "Загружаю каталог моделей", error: "Каталог сейчас недоступен.", retry: "Повторить", stale: "Показаны последние доступные данные.", updated: "Получены", free: "Без Premium", premium: "Премиум", search: "Поиск модели или разработчика", empty: "Ничего не найдено.", more: "Показать ещё", compare: "Сравнение", compareHint: "Выберите до трёх моделей, чтобы сравнить результаты одного и того же теста.", limit: "Выбраны три модели. Уберите одну, чтобы добавить другую.", compareAdd: "Сравнить", remove: "Убрать", score: "Рейтинг", context: "Контекст", release: "Дата выхода", prices: "Вход / выход, USD за 1 млн токенов", coverage: "Покрытие тестов", testsList: "Результаты тестов", noData: "Подтверждённых сведений об этой версии нет.", noTests: "Результаты тестов не опубликованы.", metric: "Показатель", source: "Источник", sourceNote: "Оценивайте отдельные тесты по их шкалам; пропуск не означает ноль. Контекст и цена в источнике не гарантируют лимит или стоимость конкретного подключения VVVion.", unknown: "Нет данных", modelType: "Тип", license: "Открытая модель", yes: "Да", no: "Нет", sourceDown: "BenchGecko временно недоступен.", text: "Текст", vision: "Зрение", image: "Изображения", video: "Видео", audio: "Аудио", emb: "Эмбеддинги" },
  en: { back: "Services", heading: "Models under the microscope", intro: "Compare capabilities, context windows and benchmark results for the models available in VVVion.", models: "In catalog", matched: "With data", tests: "Distinct benchmarks", loading: "Loading model catalog", error: "The catalog is currently unavailable.", retry: "Retry", stale: "Showing the latest available data.", updated: "Fetched", free: "No Premium", premium: "Premium", search: "Search models or developers", empty: "Nothing found.", more: "Show more", compare: "Compare models", compareHint: "Select up to three models to compare results on the same tests.", limit: "Three models selected. Remove one to add another.", compareAdd: "Compare", remove: "Remove", score: "Rating", context: "Context", release: "Release date", prices: "Input / output, USD per 1M tokens", coverage: "Benchmark coverage", testsList: "Benchmark results", noData: "No verified information for this version.", noTests: "No published benchmark results.", metric: "Metric", source: "Source", sourceNote: "Compare individual tests on their own scales; missing scores are not zero. Published context and price are not guarantees for your VVVion connection.", unknown: "No data", modelType: "Type", license: "Open model", yes: "Yes", no: "No", sourceDown: "BenchGecko is temporarily unavailable.", text: "Text", vision: "Vision", image: "Images", video: "Video", audio: "Audio", emb: "Embeddings" },
  kk: { back: "Сервистер", heading: "Үлгілерді жақыннан қарау", intro: "VVVion-дағы үлгілердің мүмкіндіктерін, контекстін және сынақ нәтижелерін салыстырыңыз.", models: "Каталогта", matched: "Дерегі бар", tests: "Әртүрлі сынақ", loading: "Үлгілер каталогы жүктелуде", error: "Каталог қазір қолжетімсіз.", retry: "Қайталау", stale: "Соңғы қолжетімді деректер көрсетілді.", updated: "Алынған күні", free: "Premium қажет емес", premium: "Премиум", search: "Үлгі немесе әзірлеуші бойынша іздеу", empty: "Ештеңе табылмады.", more: "Тағы көрсету", compare: "Үлгілерді салыстыру", compareHint: "Бірдей сынақтардың нәтижесін салыстыру үшін үш үлгіге дейін таңдаңыз.", limit: "Үш үлгі таңдалған. Басқасын қосу үшін біреуін алып тастаңыз.", compareAdd: "Салыстыру", remove: "Алып тастау", score: "Рейтинг", context: "Контекст", release: "Шыққан күні", prices: "Кіріс / шығыс, 1 млн токенге USD", coverage: "Сынақтар саны", testsList: "Сынақ нәтижелері", noData: "Бұл нұсқа туралы расталған дерек жоқ.", noTests: "Сынақ нәтижелері жарияланбаған.", metric: "Көрсеткіш", source: "Дереккөз", sourceNote: "Әр сынақты өз шкаласымен салыстырыңыз; бос мән нөл емес. Жарияланған контекст пен баға VVVion қосылымының лимитіне не бағасына кепілдік бермейді.", unknown: "Дерек жоқ", modelType: "Түрі", license: "Ашық үлгі", yes: "Иә", no: "Жоқ", sourceDown: "BenchGecko уақытша қолжетімсіз.", text: "Мәтін", vision: "Көру", image: "Сурет", video: "Бейне", audio: "Аудио", emb: "Эмбеддингтер" },
} as const;

const epochCopy = {
  ru: { organization: "Разработчик", publication: "Дата публикации", parameters: "Параметры", interval: "Доверительный интервал по оценке Epoch AI", comparisons: "В авто-режиме сначала идут модели с рейтингом BenchGecko, затем модели с индексом Epoch AI. Баллы разных источников не сопоставляются.", official: "Спецификация разработчика", choose: "Источник рейтинга", auto: "Авто" },
  en: { organization: "Developer", publication: "Publication date", parameters: "Parameters", interval: "Epoch AI credible interval", comparisons: "Auto shows the BenchGecko group first, then Epoch AI. Scores on different scales are not compared.", official: "Publisher specification", choose: "Rating source", auto: "Auto" },
  kk: { organization: "Әзірлеуші", publication: "Жарияланған күні", parameters: "Параметрлер", interval: "Epoch AI сенімділік аралығы", comparisons: "Авто режимінде әуелі BenchGecko, содан кейін Epoch AI тобы көрсетіледі. Әртүрлі шкаладағы ұпайлар салыстырылмайды.", official: "Әзірлеуші сипаттамасы", choose: "Рейтинг дереккөзі", auto: "Авто" },
};

const epochModelsHref = "https://epoch.ai/data/pcd/documentation";
const epochBenchHref = "https://epoch.ai/data/benchmarking";
const epochEciHref = "https://epoch.ai/eci";

function EpochLink({ href = epochModelsHref }: { href?: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-xs font-normal text-accent underline-offset-4 hover:underline">Epoch AI</a>;
}

function epochDisplay(model: AiBenchModel, lang: keyof typeof epochCopy, number: Intl.NumberFormat) {
  const epoch = model.epoch;
  const s = epochCopy[lang];
  return [
    { label: s.organization, value: epoch?.organization ?? dash, href: epochModelsHref },
    { label: s.publication, value: dateLabel(epoch?.publicationDate, lang), href: epochModelsHref },
    { label: s.parameters, value: epoch?.parameters == null ? dash : number.format(epoch.parameters), href: epochModelsHref },
    {
      label: "ECI", value: epoch?.eci == null ? dash : number.format(epoch.eci), href: epochEciHref,
      interval: epoch?.eciLow != null && epoch?.eciHigh != null ? `${s.interval}: ${number.format(epoch.eciLow)}–${number.format(epoch.eciHigh)}` : undefined,
    },
  ];
}

type BenchCopy = (typeof copy)[keyof typeof copy];
const dash = "—";
const pageSize = 18;
const badgeClass = "rounded-full border border-line bg-bg px-2.5 py-1 text-xs font-semibold";

function dateLabel(raw: string | undefined, lang: string) {
  if (!raw) return dash;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw + "T00:00:00Z" : raw);
  return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(date) : dash;
}

function sourceHref(raw: string | undefined) {
  if (!raw) return undefined;
  try { const link = new URL(raw); return link.protocol === "https:" && !link.username && !link.password ? link.href : undefined; }
  catch { return undefined; }
}

function benchmarkValue(score: AiBenchScore | undefined, number: Intl.NumberFormat) {
  if (!score) return dash;
  return number.format(score.value) + (score.unit === "%" ? "%" : score.unit ? " " + score.unit : score.maxScore ? " / " + number.format(score.maxScore) : "");
}

function kind(model: AiBenchModel, s: BenchCopy) {
  switch (model.benchmarkType || model.kind) {
    case "llm": case "chat": case "text": return s.text;
    case "vision": case "multimodal": return s.vision;
    case "image": return s.image;
    case "video": return s.video;
    case "audio": case "tts": return s.audio;
    case "embedding": return s.emb;
    default: return model.kind;
  }
}

function BenchmarkName({ item, label }: { item: AiBenchScore; label: string }) {
  const href = sourceHref(item.sourceUrl);
  return <span className="break-words">
    <span>{item.name}</span>
    {href ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label}: ${item.name}`} className="ms-1 inline-flex align-middle text-accent hover:underline"><ArrowUpRight className="size-3.5" aria-hidden="true" /></a> : null}
    {item.category ? <span className="block text-xs font-normal text-muted">{item.category}</span> : null}
  </span>;
}

export function BenchService({ onBack }: { onBack?: () => void }) {
  const lang = useLang();
  const s = copy[lang];
  const HeroHeading = onBack ? "h1" : "h2";
  const publicLink = { ru: "Публичная страница", en: "Public page", kk: "Ашық бет" }[lang];
  const { data, loading, error, retry } = useAiBenchCatalog();
  const [query, setQuery] = useState("");
  const [ratingMode, setRatingMode] = useState<RatingMode>("best");
  const [count, setCount] = useState(pageSize);
  const [selectedIds, setSelected] = useState<string[]>([]);
  const number = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 3 }), [lang]);
  const models = data?.models;
  const queryLower = query.trim().normalize("NFKC").toLocaleLowerCase(lang);
  const visible = useMemo(() => (models ?? []).filter(m => [m.name, m.id, m.provider, m.epoch?.organization, m.official?.developer].some(v => v?.normalize("NFKC").toLocaleLowerCase(lang).includes(queryLower)))
    .sort((a, b) => compareBenchRating(benchRating(a, ratingMode), benchRating(b, ratingMode)) || a.name.localeCompare(b.name, lang)), [lang, models, queryLower, ratingMode]);
  const selected = selectedIds.flatMap(id => { const value = models?.find(m => m.id === id); return value ? [value] : []; });
  const availableTests = useMemo(() => new Set(models?.flatMap(m => m.benchmarks.map(b => b.id))).size, [models]);
  const sourceDown = Boolean(data?.source.stale && !data.source.fetchedAt);
  const matchCount = models?.filter(m => m.benchSlug || m.epoch || m.official).length ?? 0;
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(x => x !== id) : current.length < 3 ? [...current, id] : current);
  return <div className={onBack ? "h-full min-w-0 overflow-y-auto overscroll-contain text-fg" : "min-w-0 text-fg"} data-ai-bench>
    <div className={onBack ? "mx-auto max-w-6xl space-y-5 px-3 pb-8 pt-3 sm:px-6 sm:pt-5" : "mx-auto max-w-6xl space-y-5 pb-8"}>
      {onBack ? <div className="flex flex-wrap items-center justify-between gap-x-2">
        <button type="button" className="press inline-flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-sm font-medium text-muted hover:bg-subtle hover:text-fg" onClick={onBack}>
          <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{s.back}
        </button>
        <Link to="/ai-bench" search={{ lang }} className="press inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm text-accent hover:bg-subtle">
          {publicLink}<ArrowUpRight aria-hidden="true" className="size-4" />
        </Link>
      </div> : null}
      <header className="relative isolate overflow-hidden rounded-[1.7rem] border border-[#627ac2]/40 bg-[#101c36] px-4 py-6 text-[#edf3ff] sm:p-9">
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-72 opacity-45 [mask-image:linear-gradient(to_right,transparent,#000_42%)] sm:w-[56%] sm:opacity-75">
          <img src="/services/bench-v2.svg" alt="" className="size-full object-cover object-center" />
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-[#1d2a47]/90 px-3 py-1.5 text-xs font-semibold tracking-wide text-[#d0defa]">
          <FlaskConical className="size-4" aria-hidden="true" /> AI Bench
        </div>
        <HeroHeading className="mt-3 max-w-[21ch] text-balance font-serif text-3xl leading-tight tracking-tight sm:text-5xl">{s.heading}</HeroHeading>
        <p className="mt-2 max-w-[38ch] text-sm leading-relaxed text-[#d1dbef] sm:text-base">{s.intro}</p>
        <dl className="mt-5 grid max-w-lg grid-cols-3 gap-1.5 sm:gap-3">
          {([{ title: s.models, value: models?.length }, { title: s.matched, value: models ? matchCount : undefined }, { title: s.tests, value: models ? availableTests : undefined }]).map(item =>
            <div key={item.title} className="min-w-0 rounded-xl border border-white/20 bg-[#0d172c]/85 px-2 py-2 sm:p-3">
              <dt className="break-words text-[11px] leading-tight text-[#c2cde3] sm:text-xs">{item.title}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">{item.value == null ? dash : number.format(item.value)}</dd>
            </div>)}
        </dl>
      </header>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <a href="https://benchgecko.ai/models" className="inline-flex min-h-10 items-center gap-1 rounded-md font-semibold text-accent underline-offset-4 hover:underline" target="_blank" rel="noopener noreferrer">{s.source}: BenchGecko <ArrowUpRight className="size-3" aria-hidden="true" /></a>
        <span>{s.source}: <EpochLink /> · <a href={epochBenchHref} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{s.testsList}</a></span>
        {data?.source.fetchedAt ? <span>BenchGecko · {s.updated}: {dateLabel(data.source.fetchedAt, lang)}</span> : null}
        {data?.source.stale || (error && models) ? <span role="status">{sourceDown ? s.sourceDown : s.stale}</span> : null}
      </div>
      {!models && loading ? <div className="grid min-h-28 place-items-center" aria-label={s.loading}><PageLoader label={s.loading} /></div> : null}
      {!models && error ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-elev p-4"><p role="status">{s.error}</p><button type="button" className="press min-h-11 rounded-xl bg-subtle px-4 text-sm" onClick={retry}>{s.retry}</button></div> : null}
      {models ? <>
        <label className="inline-flex min-h-11 flex-wrap items-center gap-2 text-sm text-muted">
          {epochCopy[lang].choose}
          <select className="min-h-11 rounded-xl border border-line bg-elev px-3 text-fg" value={ratingMode} onChange={e => {
            setRatingMode(e.target.value as RatingMode);
            setCount(pageSize);
          }}>
            <option value="best">{epochCopy[lang].auto}</option>
            <option value="benchgecko">BenchGecko</option>
            <option value="epoch">Epoch AI · ECI</option>
          </select>
        </label>
        <section className="space-y-3 rounded-2xl border border-line bg-elev p-3 sm:p-4" aria-label={s.compare}>
          <h2 className="flex items-center gap-2 text-base font-semibold"><Layers3 className="size-4 text-accent" aria-hidden="true" />{s.compare}</h2>
          <p className="text-sm text-muted" aria-live="polite">{selected.length >= 3 ? s.limit : s.compareHint}</p>
          {selected.length ? <div className="flex flex-wrap gap-2">
            {selected.map(m => <button key={m.id} type="button" className="press inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-xl border border-line bg-subtle px-3 text-sm" onClick={() => toggle(m.id)} aria-label={s.remove + ": " + m.name}><span className="truncate">{m.name}</span><X className="size-3.5 shrink-0" aria-hidden="true" /></button>)}
          </div> : null}
          {selected.length ? <CompareTable models={selected} s={s} lang={lang} number={number} /> : null}
        </section>
        <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-elev px-3 focus-within:border-accent">
          <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
          <input type="search" className="min-h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted" aria-label={s.search} placeholder={s.search} maxLength={100} value={query} onChange={e => { setCount(pageSize); setQuery(e.target.value); }} />
        </label>
        <ul className="grid min-w-0 gap-3 min-[620px]:grid-cols-2 lg:grid-cols-3">
          {visible.slice(0, count).map(m => <li key={m.id} className="min-w-0">
            <ModelCard model={m} ratingMode={ratingMode} s={s} lang={lang} number={number} selected={selectedIds.includes(m.id)} limited={selectedIds.length >= 3} sourceDown={sourceDown} toggle={() => toggle(m.id)} />
          </li>)}
        </ul>
        {!visible.length ? <p role="status" className="py-4 text-center text-sm text-muted">{s.empty}</p> : null}
        {visible.length > count ? <button type="button" className="press mx-auto block min-h-11 rounded-xl border border-line bg-elev px-4 text-sm" onClick={() => setCount(c => c + pageSize)}>{s.more}</button> : null}
      </> : null}
      <p className="max-w-prose border-t border-line pt-4 text-xs leading-relaxed text-muted">{s.sourceNote} {epochCopy[lang].comparisons}</p>
    </div>
  </div>;
}

function ModelCard({ model, ratingMode, s, lang, number, selected, limited, sourceDown, toggle }: {
  model: AiBenchModel; ratingMode: RatingMode; s: BenchCopy; lang: keyof typeof epochCopy; number: Intl.NumberFormat; selected: boolean; limited: boolean; sourceDown: boolean; toggle: () => void;
}) {
  const rating = benchRating(model, ratingMode);
  const context = benchContext(model);
  const released = benchRelease(model);
  return <article className="space-y-3 rounded-2xl border border-line bg-elev p-4">
    <div className="flex items-start gap-2">
      <span aria-hidden="true" className="grid size-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Activity className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <h3 className="break-words font-semibold leading-tight">{model.name}</h3>
        <p className="mt-1 break-words text-xs text-muted">
          {model.official ? <><a href={model.official.sourceUrl} target="_blank" rel="noopener noreferrer" title={epochCopy[lang].official} className="text-accent hover:underline">{model.official.developer}</a> · </> :
            model.epoch?.organization || model.provider ? <>{model.epoch?.organization ?? model.provider} · </> : null}
          {kind(model, s)}
        </p>
      </div>
      <span className={badgeClass + (model.premium ? " text-accent" : " text-muted")}>{model.premium ? s.premium : s.free}</span>
    </div>
    <dl className="grid grid-cols-2 gap-2 text-sm">
      <Fact label={s.score + (rating ? " · " + ratingSourceLabel(rating.source) : "")} value={rating ? number.format(rating.value) : dash} />
      <Fact label={s.context + (model.contextWindow == null ? "" : " · BenchGecko")} value={context == null ? dash : number.format(context)} source={model.contextWindow == null && context != null ? model.official?.sourceUrl : undefined} sourceLabel={epochCopy[lang].official} />
      <Fact label={s.release + (model.releaseDate ? " · BenchGecko" : "")} value={dateLabel(released, lang)} source={!model.releaseDate && released ? epochModelsHref : undefined} sourceLabel="Epoch AI" />
      <Fact label={s.coverage + (model.benchSlug ? " · BenchGecko" : "")} value={model.benchSlug ? number.format(model.benchmarks.length) : dash} />
    </dl>
    {model.epoch ? <dl className="space-y-1 border-t border-line pt-2 text-xs text-muted">
      {epochDisplay(model, lang, number).filter(field => field.value !== dash).map(field =>
        <div key={field.label} className="flex flex-wrap items-baseline gap-x-1.5">
          <dt>{field.label}:</dt><dd className="break-words font-semibold text-fg" title={field.interval}>{field.value}</dd><dd><EpochLink href={field.href} /></dd>
        </div>)}
    </dl> : null}
    {!sourceDown && !model.benchSlug && !model.epoch && !model.official ? <p className="text-xs text-muted">{s.noData}</p> : null}
    <details className="group rounded-xl border border-line bg-bg">
      <summary className="min-h-11 cursor-pointer break-words px-3 py-2.5 text-sm font-medium">{s.testsList}{model.benchmarks.length ? <span className="text-xs font-normal text-muted"> · BenchGecko</span> : null}</summary>
      {model.benchmarks.length ? <ul className="space-y-2 px-3 pb-3 text-sm">
        {model.benchmarks.map(b => <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-line pt-2"><BenchmarkName item={b} label={s.source} /><span className="text-right tabular-nums">{benchmarkValue(b, number)}</span></li>)}
      </ul> : <p className="px-3 pb-3 text-sm text-muted">{s.noTests}</p>}
    </details>
    <button type="button" className="press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-subtle px-3 text-sm font-medium data-[on=true]:border-accent data-[on=true]:text-accent disabled:opacity-50" data-on={selected} disabled={!selected && limited} onClick={toggle} aria-pressed={selected} aria-label={s.compareAdd + ": " + model.name}>
      {selected ? <Check className="size-4" aria-hidden="true" /> : <ChartNoAxesColumnIncreasing className="size-4" aria-hidden="true" />}{selected ? s.remove : s.compareAdd}
    </button>
  </article>;
}

function Fact({ label, value, source, sourceLabel }: { label: string; value: string; source?: string; sourceLabel?: string }) {
  return <div className="min-w-0 rounded-xl bg-bg px-2.5 py-2">
    <dt className="break-words text-xs text-muted">{label}</dt><dd className="mt-0.5 break-words font-semibold tabular-nums" title={value}>{value}</dd>
    {source ? <dd><a href={source} target="_blank" rel="noopener noreferrer" className="break-words text-xs text-accent hover:underline">{sourceLabel}</a></dd> : null}
  </div>;
}

function CompareTable({ models, s, lang, number }: { models: AiBenchModel[]; s: BenchCopy; lang: keyof typeof epochCopy; number: Intl.NumberFormat }) {
  const byModel = models.map(m => new Map(m.benchmarks.map(b => [b.id, b])));
  const scores = [...new Map(models.flatMap(m => m.benchmarks.map(b => [b.id, b] as const))).values()]
    .sort((a, b) => (a.category ?? "").localeCompare(b.category ?? "", lang) || a.name.localeCompare(b.name, lang));
  const n = (v: number | undefined) => v == null ? dash : number.format(v);
  const facts: [string, (m: AiBenchModel) => string][] = [
    [s.modelType, m => kind(m, s)],
    [epochCopy[lang].organization, m => m.official?.developer ?? m.epoch?.organization ?? m.provider ?? dash],
    [s.score + " · BenchGecko", m => n(m.score)],
    [s.context, m => n(benchContext(m))],
    [s.release, m => dateLabel(benchRelease(m), lang)],
    [s.license, m => m.openSource == null ? dash : m.openSource ? s.yes : s.no],
    [s.prices, m => m.priceInput == null && m.priceOutput == null ? dash : n(m.priceInput) + " / " + n(m.priceOutput)],
  ];
  const cell = "min-w-28 max-w-48 border-b border-line px-3 py-2 text-start align-top break-words";
  return <div className="overflow-x-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} role="region" aria-label={s.compare}>
    <table className="w-full border-separate border-spacing-0 bg-bg text-sm">
      <thead><tr><th scope="col" className={cell}>{s.metric}</th>
        {models.map(m => <th scope="col" className={cell} key={m.id}>{m.name}</th>)}
      </tr></thead>
      <tbody>
        {facts.map(([label, value]) => <tr key={label}><th scope="row" className={cell + " font-medium text-muted"}>{label}{label === s.license || label === s.prices ? <span className="block text-xs font-normal">BenchGecko</span> : null}</th>
          {models.map(m => <td className={cell + " tabular-nums"} key={m.id}>{value(m)}
            {label === epochCopy[lang].organization && value(m) !== dash ? <span className="block text-xs text-muted">
              {m.official ? <a href={m.official.sourceUrl} className="text-accent hover:underline" target="_blank" rel="noopener noreferrer">{epochCopy[lang].official}</a> : m.epoch?.organization ? <EpochLink /> : "BenchGecko"}
            </span> : null}
            {label === s.context && benchContext(m) != null ? <span className="block text-xs text-muted">{m.contextWindow == null && m.official ? <a href={m.official.sourceUrl} className="text-accent hover:underline" target="_blank" rel="noopener noreferrer">{epochCopy[lang].official}</a> : "BenchGecko"}</span> : null}
            {label === s.release && benchRelease(m) ? <span className="block text-xs text-muted">{m.releaseDate ? "BenchGecko" : <EpochLink />}</span> : null}
          </td>)}
        </tr>)}
        {models.some(m => m.epoch) ? epochDisplay(models[0], lang, number).map((field, index) => {
          const values = models.map(m => epochDisplay(m, lang, number)[index]);
          return index !== 0 && values.some(v => v.value !== dash) ? <tr key={field.label}>
            <th scope="row" className={cell + " font-medium text-muted"}>{field.label}<span className="block"><EpochLink href={field.href} /></span></th>
            {values.map((v, i) => <td className={cell + " tabular-nums"} key={models[i].id} title={v.interval}>{v.value}</td>)}
          </tr> : null;
        }) : null}
        {scores.map(b => <tr key={b.id}><th scope="row" className={cell + " font-medium"}><BenchmarkName item={b} label={s.source} /></th>
          {models.map((m, i) => <td className={cell + " tabular-nums"} key={m.id}>{benchmarkValue(byModel[i]?.get(b.id), number)}</td>)}
        </tr>)}
      </tbody>
    </table>
  </div>;
}
