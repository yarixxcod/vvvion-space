import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, Clock3, FileText, Gamepad2, ImageIcon, KeyRound, MessageCircle, Mic, Minus, Search, Sparkles } from "lucide-react";
import { LANDING, type LandingText } from "./landing-text";
import { TOPICS, TOPIC_LABELS, TOPIC_TEXT, type Topic } from "./landing-topics";
import { handQuestion } from "./artifact-context";
import { Mark } from "./mark";
import { Wordmark } from "./wordmark";
import { GUEST_PICTURE_LIMIT, GUEST_QUESTION_LIMIT } from "@/lib/ai/guest-limit";
import { LangSwitch, useLang } from "@/lib/lang";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import type { LandingFacts } from "@/lib/landing-facts";
import { about, currencyOfLang, currencyOfZone, money, sample, type Currency } from "@/lib/visitor-currency";
import { isSiteHost } from "@/lib/site-hosts";
import "./landing.css";

type Format = keyof LandingText["demo"]["formats"];
type Mode = "question" | "picture";

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

/** The server knows the country from the address. When it does not, the browser's clock does, and the language is the last guess. */
function useCurrency(known: Currency | null): Currency {
  const lang = useLang();
  const [zone, setZone] = useState<Currency | null>(null);
  useEffect(() => {
    try { if (!known) setZone(currencyOfZone(Intl.DateTimeFormat().resolvedOptions().timeZone)); } catch { /* the language decides */ }
  }, [known]);
  return known ?? zone ?? currencyOfLang(lang);
}

function Head({ text, home = false }: { text: LandingText; home?: boolean }) {
  const lang = useLang();
  const { user } = useCurrentUserState();
  const links = [["features", text.nav.features], ["all", text.nav.all], ["results", text.nav.results], ["prices", text.nav.prices], ["apps", text.nav.apps], ["faq", text.nav.faq]] as const;
  return (
    <header className="lp-head">
      <div className="lp-wrap">
        <Link to="/" search={{ lang }} className="lp-brand" aria-label="VVVion Space"><Mark size={34} /><Wordmark /></Link>
        <nav className="lp-nav" aria-label={text.nav.features}>
          {links.map(([id, name]) => home ? <a key={id} href={`#${id}`}>{name}</a> : <Link key={id} to="/" search={{ lang }} hash={id}>{name}</Link>)}
        </nav>
        <span className="lp-head-end">
          <LangSwitch compact />
          {user
            ? <Link to="/" search={{ lang, app: true }} className="lp-btn">{text.nav.open}</Link>
            : <>
                <Link to="/" search={{ lang, app: true }} className="lp-btn lp-btn-quiet lp-wide">{text.nav.open}</Link>
                <Link to="/login" search={{ lang, mode: "in" }} className="lp-btn">{text.nav.signIn}</Link>
              </>}
        </span>
      </div>
    </header>
  );
}

function Foot({ text }: { text: LandingText }) {
  const lang = useLang();
  return (
    <footer className="lp-foot">
      <div className="lp-wrap">
        <Wordmark />
        <nav aria-label={text.topics}>
          {TOPICS.map((topic) => <Link key={topic} to="/ai/$topic" params={{ topic }} search={{ lang }}>{TOPIC_TEXT[lang][topic].name}</Link>)}
        </nav>
        <nav aria-label="VVVion Space">
          <Link to="/about" search={{ lang }}>{text.foot.about}</Link>
          <Link to="/updates" search={{ lang }}>{text.foot.updates}</Link>
          <Link to="/ai-bench" search={{ lang }}>{text.foot.api}</Link>
          <Link to="/c/$section" params={{ section: "apps" }} search={{ lang }}>{text.nav.apps}</Link>
          <Link to="/legal" search={{ lang }}>{text.foot.legal}</Link>
        </nav>
        <p>{text.foot.note}</p>
      </div>
    </footer>
  );
}

function Faq({ title, items }: { title: string; items: { q: string; a: string }[] }) {
  return (
    <section id="faq" className="lp-wrap lp-section lp-side">
      <h2>{title}</h2>
      <div className="lp-faq">
        {items.map((item) => <details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>)}
      </div>
    </section>
  );
}

const ICONS = [FileText, Clock3, Search, ImageIcon, Mic, KeyRound];
const PARTS = [Sparkles, MessageCircle, Gamepad2];
const PAGES: (Topic | undefined)[] = ["documents", undefined, undefined, "images", undefined, undefined];

/** What a visitor without an account sees on "/". The chat itself is at "/?app=1" and opens with the question asked here. */
export function Landing({ facts, models }: { facts: LandingFacts; models: string[] }) {
  const lang = useLang();
  const text = LANDING[lang];
  const navigate = useNavigate();
  const currency = useCurrency(facts.currency);

  useEffect(() => {
    // Installed from the browser before the start address changed: it is an app there, not a page about one.
    const nav = navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches) void navigate({ to: "/", search: { app: true }, replace: true });
  }, [navigate]);

  return (
    <div className="lp">
      <Head text={text} home />
      <main>
        <section className="lp-hero lp-wrap">
          <div className="lp-hero-text">
            <h1>{text.h1}</h1>
            <p className="lp-lead">{text.lead}</p>
            <p className="lp-also">{text.also}</p>
            <Ask text={text} questions={text.questions} />
          </div>
          <Demo text={text} currency={currency} />
        </section>

        {models.length > 1 ? (
          <p className="lp-models lp-wrap"><span>{text.models.name}</span>{models.map((name) => <b key={name}>{name}</b>)}<span>{text.models.own}</span></p>
        ) : null}

        <section id="features" className="lp-wrap lp-section">
          <h2>{text.features.title}</h2>
          <p className="lp-section-lead">{text.features.lead}</p>
          <ul className="lp-main">
            {text.features.main.map((item, i) => {
              const Icon = ICONS[i] ?? FileText;
              const topic = PAGES[i];
              return (
                <li key={item.name}>
                  <Icon aria-hidden="true" />
                  <h3>{topic ? <Link to="/ai/$topic" params={{ topic }} search={{ lang }}>{item.name}</Link> : item.name}</h3>
                  <p>{item.text}</p>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="all" className="lp-wrap lp-section">
          <h2>{text.all.title}</h2>
          <p className="lp-section-lead">{text.all.lead}</p>
          <div className="lp-prices lp-all">
            {text.all.parts.map((part, i) => {
              const Icon = PARTS[i] ?? Sparkles;
              return (
                <article key={part.name}>
                  <Icon aria-hidden="true" />
                  <h3>{part.name}</h3>
                  <p className="lp-all-line">{part.line}</p>
                  <p>{part.text}</p>
                  <ul>{part.links.map(([name, slug]) => <li key={slug}><Check aria-hidden="true" />{slug === "telegram"
                    ? <Link to="/ai/$topic" params={{ topic: "telegram" }} search={{ lang }}>{name}</Link>
                    : <Link to="/c/$section" params={{ section: slug }} search={{ lang }}>{name}</Link>}</li>)}</ul>
                </article>
              );
            })}
          </div>
        </section>

        <Results text={text} />
        <Prices text={text} facts={facts} currency={currency} />
        <Apps text={text} />
        <Faq title={text.faqTitle} items={text.faq} />
      </main>
      <Foot text={text} />
    </div>
  );
}

/** A page about one thing people look for: same first question box, its own examples and answers. */
export function TopicPage({ topic, bot }: { topic: Topic; bot: string }) {
  const lang = useLang();
  const text = LANDING[lang];
  const page = TOPIC_TEXT[lang][topic];
  const labels = TOPIC_LABELS[lang];
  const file = topic === "presentations" || topic === "documents" || topic === "spreadsheets";
  return (
    <div className="lp">
      <Head text={text} />
      <main>
        <section className="lp-wrap lp-topic">
          <nav className="lp-crumbs" aria-label={labels.home}><Link to="/" search={{ lang }}>{labels.home}</Link><span aria-hidden="true">/</span><span aria-current="page">{page.name}</span></nav>
          <h1>{page.h1}</h1>
          <p className="lp-lead">{page.lead}</p>
          {topic === "telegram" && bot ? <a className="lp-btn lp-btn-main lp-bot" href={`https://t.me/${bot}`} target="_blank" rel="noopener noreferrer">{text.bot}</a> : null}
          <Ask text={text} questions={page.examples} start={topic === "images" ? "picture" : "question"} />
          {file ? <p className="lp-files">{labels.files} <Link to="/login" search={{ lang }}>{text.prices.create}</Link></p> : null}
        </section>
        {topic === "images" ? <Results text={text} pictures /> : null}
        <section className="lp-wrap lp-section lp-side">
          <h2>{labels.steps}</h2>
          <ol className="lp-how">{page.steps.map((step) => <li key={step.name}><h3>{step.name}</h3><p>{step.text}</p></li>)}</ol>
        </section>
        <section className="lp-wrap lp-section lp-side">
          <h2>{labels.details}</h2>
          <dl className="lp-details">{page.details.map((item) => <div key={item.name}><dt>{item.name}</dt><dd>{item.text}</dd></div>)}</dl>
        </section>
        <Faq title={labels.faq} items={page.faq} />
        <section className="lp-wrap lp-section lp-side">
          <h2>{labels.other}</h2>
          <ul className="lp-other">
            {TOPICS.filter((item) => item !== topic).map((item) => (
              <li key={item}><h3><Link to="/ai/$topic" params={{ topic: item }} search={{ lang }}>{TOPIC_TEXT[lang][item].name}</Link></h3><p>{TOPIC_TEXT[lang][item].h1}</p></li>
            ))}
          </ul>
        </section>
      </main>
      <Foot text={text} />
    </div>
  );
}

function Results({ text, pictures = false }: { text: LandingText; pictures?: boolean }) {
  const picture = (name: "cafe" | "glass", [prompt, alt]: [string, string]) => (
    <figure className={`lp-shot lp-shot-${name}`}>
      <img src={`/start/${name}-1152.webp`} srcSet={`/start/${name}-640.webp 640w, /start/${name}-1152.webp 1152w`} sizes={name === "cafe" ? "(min-width: 62rem) 44rem, 100vw" : "(min-width: 62rem) 27rem, 100vw"} width={1152} height={864} alt={alt} loading="lazy" decoding="async" />
      <figcaption>{prompt}</figcaption>
    </figure>
  );
  return (
    <section id="results" className="lp-wrap lp-section">
      <h2>{text.results.title}</h2>
      <p className="lp-section-lead">{text.results.lead}</p>
      <div className={pictures ? "lp-results lp-results-two" : "lp-results"}>
        {picture("cafe", text.results.cafe)}
        {pictures ? null : (
          <div className="lp-found">
            <p className="lp-said">{text.results.ask}</p>
            <p>{text.results.answer}</p>
            <p className="lp-sources">{text.results.sources}: <a href="https://ru.wikipedia.org/wiki/Хан-Тенгри" target="_blank" rel="noopener noreferrer">wikipedia.org</a>, <a href="https://www.britannica.com/place/Khan-Tengri-Peak" target="_blank" rel="noopener noreferrer">britannica.com</a></p>
          </div>
        )}
        {picture("glass", text.results.glass)}
      </div>
    </section>
  );
}

function Prices({ text, facts, currency }: { text: LandingText; facts: LandingFacts; currency: Currency }) {
  const lang = useLang();
  const { free, account, premium } = text.prices;
  const { coins, days, money: prices } = facts.premium;
  const inMoney = prices[currency] ? { value: prices[currency]!, currency } : prices.RUB ? { value: prices.RUB, currency: "RUB" as const } : null;
  const perDay = (words: string, n: number | null | undefined) => (n ? [fill(words, { n: String(n).replace(/\B(?=(\d{3})+$)/g, "\u00a0") })] : []);
  const list = (items: string[], not: string[] = []) => (
    <ul>
      {items.map((item) => <li key={item}><Check aria-hidden="true" />{item}</li>)}
      {not.map((item) => <li key={item} className="lp-not"><Minus aria-hidden="true" />{item}</li>)}
    </ul>
  );
  return (
    <section id="prices" className="lp-wrap lp-section">
      <h2>{text.prices.title}</h2>
      <p className="lp-section-lead">{text.prices.lead}</p>
      <div className="lp-prices">
        <article>
          <h3>{free.name}</h3>
          <p className="lp-price">{money(0, currency)}</p>
          {list(free.items, free.not)}
          <a className="lp-btn" href="#landing-ask" onClick={(event) => { event.preventDefault(); document.getElementById("landing-ask")?.focus(); }}>{text.prices.tryUp}</a>
        </article>
        <article className="lp-price-main">
          <h3>{account.name}</h3>
          <p className="lp-price">{account.price}</p>
          {list([...(facts.daily?.free ? perDay(account.perDay, facts.daily.free) : [account.noCap]), ...account.items])}
          <Link to="/login" search={{ lang }} className="lp-btn lp-btn-main">{text.prices.create}</Link>
        </article>
        <article>
          <h3>{premium.name}</h3>
          {coins ? <p className="lp-price">{fill(premium.price, { coins: String(coins).replace(/\B(?=(\d{3})+$)/g, "\u00a0") })}</p> : null}
          {coins ? <p className="lp-price-note">{inMoney ? fill(premium.about, { money: money(about(inMoney.value), inMoney.currency), days }) : fill(premium.coins, { days })}</p> : null}
          {list([...perDay(premium.perDay, facts.daily?.premium), ...premium.items])}
        </article>
      </div>
      <p className="lp-prices-note">{text.prices.more}</p>
    </section>
  );
}

function Ask({ text, questions, start = "question" }: { text: LandingText; questions: string[]; start?: Mode }) {
  const lang = useLang();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(start);
  const [guest, setGuest] = useState(true);
  const [value, setValue] = useState("");
  const [left, setLeft] = useState({ question: GUEST_QUESTION_LIMIT, picture: GUEST_PICTURE_LIMIT });
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let gone = false;
    void fetch("/api/chat", { credentials: "same-origin" })
      .then((res) => res.json())
      .then((data: { limited?: boolean; remaining?: number; pictures?: number }) => {
        if (gone) return;
        if (data.limited === false) setGuest(false);
        if (!data.limited || typeof data.remaining !== "number") return;
        setLeft({ question: data.remaining, picture: data.pictures ?? 0 });
        if (data.remaining <= 0 && data.pictures) setMode("picture");
      })
      .catch(() => undefined);
    return () => { gone = true; };
  }, []);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const words = value.trim();
    if (!words) { field.current?.focus(); return; }
    // "Draw a cat" typed as a question is still a picture.
    const kind: Mode = /^(нарисуй|изобрази|сгенерируй (картинку|изображение)|draw |paint |сурет сал)/i.test(words) ? "picture" : mode;
    handQuestion(words, kind);
    void navigate({ to: "/", search: { lang, app: true, new: true } });
  }

  const spent = guest && left[mode] <= 0;
  const examples = mode === "picture" ? text.pictures : questions;
  return (
    <form className="lp-ask" onSubmit={submit}>
      <div className="lp-ask-box">
        <div className="lp-ask-top">
          <label htmlFor="landing-ask">{text.ask.label}</label>
          <div className="lp-modes" role="group" aria-label={text.ask.label}>
            {(["question", "picture"] as const).map((item) => (
              <button key={item} type="button" aria-pressed={mode === item} onClick={() => { setMode(item); setValue((now) => (questions.includes(now) || text.pictures.includes(now) ? "" : now)); }}>
                {item === "picture" ? <ImageIcon aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}{text.ask[item]}
              </button>
            ))}
          </div>
        </div>
        <textarea
          id="landing-ask" ref={field} rows={3} maxLength={4000} value={value}
          placeholder={mode === "picture" ? text.ask.drawHint : text.ask.askHint}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (!spent) submit(); }
          }}
        />
        <div className="lp-ask-end">
          <p aria-live="polite">
            {spent
              ? <>{text.ask.none} <Link to="/login" search={{ lang }}>{text.ask.noneLink}</Link></>
              : !guest ? null : fill(text.ask.left, { questions: left.question, pictures: left.picture })}
          </p>
          <button type="submit" className="lp-btn lp-btn-main" disabled={spent}>{mode === "picture" ? text.ask.draw : text.ask.send}</button>
        </div>
      </div>
      <ul className="lp-examples">
        {examples.map((item) => <li key={item}><button type="button" onClick={() => { setValue(item); field.current?.focus({ preventScroll: true }); }}>{item}</button></li>)}
        <li className="lp-narrow"><Link to="/" search={{ lang, app: true }}>{text.nav.open}</Link></li>
      </ul>
    </form>
  );
}

const FORMATS: Format[] = ["pptx", "pdf", "docx", "xlsx"];

function Demo({ text, currency }: { text: LandingText; currency: Currency }) {
  const demo = text.demo;
  const [format, setFormat] = useState<Format>("pptx");
  const [seats, setSeats] = useState(30);
  const [fit, gear, chairs] = [seats * 45_000, 900_000 + seats * 16_000, seats * 18_000];
  const costs = [fit, gear, chairs, (fit + gear + chairs) / 10].map((rub) => sample(rub, currency));
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  const show = (value: number) => money(value, currency);
  const heading = fill(demo.heading, { n: seats });
  const most = Math.max(...costs);

  return (
    <section className="lp-demo" aria-label={demo.label}>
      <p className="lp-demo-label">{demo.label}</p>
      <p className="lp-said">{seats === 30 ? demo.ask : fill(demo.change, { n: seats })}</p>
      <ul className="lp-steps">{demo.steps.map((step) => <li key={step}><Check aria-hidden="true" />{step}</li>)}</ul>

      <div className="lp-tabs" role="group" aria-label={demo.steps[2]}>
        {FORMATS.map((item) => <button key={item} type="button" aria-pressed={format === item} onClick={() => setFormat(item)}>{demo.formats[item]}</button>)}
      </div>
      <div className="lp-paper" data-format={format} key={format}>
        {format === "pptx" ? (
          <div className="lp-slide">
            <p className="lp-doc-title">{heading}</p>
            <p className="lp-slide-total">{show(total)}</p>
            <ul>
              {demo.costs.map((name, i) => <li key={name}><span>{name}</span><i style={{ width: `${Math.max(3, (costs[i]! / most) * 100)}%` }} /><b>{show(costs[i]!)}</b></li>)}
            </ul>
          </div>
        ) : format === "xlsx" ? (
          <div className="lp-sheet">
            <p className="lp-formula"><b>B6</b><span>=SUM(B2:B5)</span></p>
            <table>
              <thead><tr><td /><th>A</th><th>B</th></tr></thead>
              <tbody>
                <tr className="lp-sheet-head"><th>1</th><td>{demo.sheet[0]}</td><td>{demo.sheet[1]}</td></tr>
                {demo.costs.map((name, i) => <tr key={name}><th>{i + 2}</th><td>{name}</td><td>{show(costs[i]!)}</td></tr>)}
                <tr className="lp-sheet-sum"><th>6</th><td>{demo.total}</td><td>{show(total)}</td></tr>
              </tbody>
            </table>
          </div>
        ) : format === "docx" ? (
          <div className="lp-page">
            <p className="lp-doc-title">{heading}</p>
            {demo.word.map((line) => <p key={line} className="lp-para">{fill(line, { n: seats, total: show(total), fit: show(costs[0]!), gear: show(costs[1]!), chairs: show(costs[2]!) })}</p>)}
          </div>
        ) : (
          <div className="lp-page">
            <p className="lp-doc-title">{heading}</p>
            <p>{demo.intro}</p>
            <table><tbody>
              {demo.costs.map((name, i) => <tr key={name}><td>{name}</td><td>{show(costs[i]!)}</td></tr>)}
              <tr className="lp-page-sum"><td>{demo.total}</td><td>{show(total)}</td></tr>
            </tbody></table>
          </div>
        )}
      </div>
      <label className="lp-range">
        <span>{demo.seats}</span>
        <input type="range" min={10} max={80} step={5} value={seats} onChange={(event) => setSeats(Number(event.target.value))} />
        <output>{seats}</output>
      </label>
      <p className="lp-demo-note">{demo.note} {demo.account}.</p>
    </section>
  );
}

type Device = "android" | "windows" | "linux" | "iphone";

function deviceOf(agent: string): Device | null {
  if (/iphone|ipad|ipod/i.test(agent)) return "iphone";
  if (/android/i.test(agent)) return "android";
  if (/windows nt/i.test(agent)) return "windows";
  return /linux/i.test(agent) ? "linux" : null;
}

/** Only our own file address is ever offered as a download. */
function ownFile(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const parsed = new URL(url, "https://vvvion.space");
    return parsed.protocol === "https:" && isSiteHost(parsed.hostname) && parsed.pathname.startsWith("/app/") ? parsed.pathname + parsed.search : null;
  } catch { return null; }
}

function Apps({ text }: { text: LandingText }) {
  const lang = useLang();
  const [mine, setMine] = useState<Device | null>(null);
  const [ready, setReady] = useState<Partial<Record<Device, { version: string; href: string }>>>({});

  useEffect(() => {
    let gone = false;
    setMine(deviceOf(navigator.userAgent));
    const found = (device: Device, version: unknown, href: string | null) => {
      if (!gone && typeof version === "string" && href) setReady((now) => ({ ...now, [device]: { version, href } }));
    };
    for (const [device, latest] of [["windows", "/app/desktop/latest"], ["linux", "/app/desktop/latest.deb"]] as const) {
      void fetch(`/api/app/desktop/update/${device}/x86_64/0.0.0`)
        .then(async (res) => { if (res.status === 200) found(device, ((await res.json()) as { version?: string }).version, latest); })
        .catch(() => undefined);
    }
    void fetch("/app/version.json")
      .then(async (res) => {
        if (!res.ok) return;
        const body = (await res.json()) as { versionName?: string; apkUrl?: string };
        found("android", body.versionName, ownFile(body.apkUrl));
      })
      .catch(() => undefined);
    return () => { gone = true; };
  }, []);

  const rows: { device: Device; name: string; about: string }[] = [
    { device: "android", name: "Android", about: text.apps.android },
    { device: "windows", name: "Windows", about: text.apps.windows },
    { device: "linux", name: "Linux", about: text.apps.linux },
    { device: "iphone", name: "iPhone", about: text.apps.iphone },
  ];
  return (
    <section id="apps" className="lp-wrap lp-section">
      <h2>{text.apps.title}</h2>
      <p className="lp-section-lead">{text.apps.lead}</p>
      <ul className="lp-apps">
        {rows.map(({ device, name, about }) => {
          const file = ready[device];
          return (
            <li key={device} data-mine={mine === device || undefined}>
              <h3>{name}</h3>
              <p>{about}{file ? `, ${fill(text.apps.version, { v: file.version })}` : ""}{mine === device ? <strong>{text.apps.mine}</strong> : null}</p>
              <span className="lp-apps-get">
                {device === "iphone" ? <em>{text.apps.iphoneSteps}</em>
                  : !file ? <Link to="/c/$section" params={{ section: "apps" }} search={{ lang }} className="lp-btn lp-btn-quiet">{text.apps.page}</Link>
                  : device === "linux" ? <><a className="lp-btn" href="/app/desktop/latest.deb">{text.apps.download} deb</a><a className="lp-btn" href="/app/desktop/latest.rpm">{text.apps.download} rpm</a></>
                  : <a className="lp-btn" href={file.href}>{text.apps.download}</a>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
