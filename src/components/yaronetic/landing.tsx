import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, ImageIcon, MessageCircle } from "lucide-react";
import { LANDING, type LandingText } from "./landing-text";
import { handQuestion } from "./artifact-context";
import { Mark } from "./mark";
import { Wordmark } from "./wordmark";
import { GUEST_PICTURE_LIMIT, GUEST_QUESTION_LIMIT } from "@/lib/ai/guest-limit";
import { LangSwitch, useLang } from "@/lib/lang";
import { isSiteHost } from "@/lib/site-hosts";
import "./landing.css";

type Format = keyof LandingText["demo"]["formats"];
type Mode = "question" | "picture";

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

/** What a visitor without an account sees on "/". The chat itself is at "/?app=1" and opens with the question asked here. */
export function Landing() {
  const lang = useLang();
  const text = LANDING[lang];
  const navigate = useNavigate();
  const chat = { lang, app: true } as const;

  useEffect(() => {
    // Installed from the browser before the start address changed: it is an app there, not a page about one.
    const nav = navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches) void navigate({ to: "/", search: { app: true }, replace: true });
  }, [navigate]);

  return (
    <div className="lp">
      <header className="lp-head lp-wrap">
        <span className="lp-brand"><Mark size={34} /><Wordmark /></span>
        <nav className="lp-nav" aria-label={text.nav.features}>
          <a href="#features">{text.nav.features}</a>
          <a href="#apps">{text.nav.apps}</a>
          <a href="#faq">{text.nav.faq}</a>
        </nav>
        <span className="lp-head-end">
          <LangSwitch compact />
          <Link to="/" search={chat} className="lp-btn lp-btn-quiet lp-wide">{text.nav.open}</Link>
          <Link to="/login" search={{ lang }} className="lp-btn">{text.nav.signIn}</Link>
        </span>
      </header>

      <main>
        <section className="lp-hero lp-wrap">
          <div className="lp-hero-text">
            <h1>{text.h1}</h1>
            <p className="lp-lead">{text.lead}</p>
            <Ask text={text} />
          </div>
          <Demo text={text} />
        </section>

        <section id="features" className="lp-wrap lp-section">
          <h2>{text.features.title}</h2>
          <div className="lp-groups">
            {text.features.groups.map((group) => (
              <div key={group.name} className="lp-group">
                <h3>{group.name}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item.name}>
                      <h4>{item.slug ? <Link to="/c/$section" params={{ section: item.slug }} search={{ lang }}>{item.name}</Link> : item.name}</h4>
                      <p>{item.text}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <Apps text={text} />

        <section className="lp-wrap lp-section">
          <h2>{text.account.title}</h2>
          <table className="lp-table">
            <thead><tr><td /><th scope="col">{text.account.without}</th><th scope="col">{text.account.with}</th></tr></thead>
            <tbody>
              {text.account.rows.map(([name, without, withAccount]) => (
                <tr key={name}><th scope="row">{name}</th><td data-label={text.account.without}>{without}</td><td data-label={text.account.with}>{withAccount}</td></tr>
              ))}
            </tbody>
          </table>
          <Link to="/login" search={{ lang }} className="lp-btn lp-btn-main">{text.account.create}</Link>
        </section>

        <section id="faq" className="lp-wrap lp-section">
          <h2>{text.faqTitle}</h2>
          <div className="lp-faq">
            {text.faq.map((item) => <details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>)}
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap">
          <Wordmark />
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
    </div>
  );
}

function Ask({ text }: { text: LandingText }) {
  const lang = useLang();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("question");
  const [value, setValue] = useState("");
  const [left, setLeft] = useState({ question: GUEST_QUESTION_LIMIT, picture: GUEST_PICTURE_LIMIT });
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let gone = false;
    void fetch("/api/chat", { credentials: "same-origin" })
      .then((res) => res.json())
      .then((data: { limited?: boolean; remaining?: number; pictures?: number }) => {
        if (gone || !data.limited || typeof data.remaining !== "number") return;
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

  const spent = left[mode] <= 0;
  const examples = mode === "picture" ? text.pictures : text.questions;
  return (
    <form className="lp-ask" onSubmit={submit}>
      <div className="lp-ask-box">
        <div className="lp-ask-top">
          <label htmlFor="landing-ask">{text.ask.label}</label>
          <div className="lp-modes" role="group" aria-label={text.ask.label}>
            {(["question", "picture"] as const).map((item) => (
              <button key={item} type="button" aria-pressed={mode === item} onClick={() => { setMode(item); setValue((now) => (text.questions.includes(now) || text.pictures.includes(now) ? "" : now)); }}>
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
              : fill(text.ask.left, { questions: left.question, pictures: left.picture })}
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

function Demo({ text }: { text: LandingText }) {
  const demo = text.demo;
  const [format, setFormat] = useState<Format>("pptx");
  const [seats, setSeats] = useState(30);
  const money = (value: number) => Math.round((value * demo.money.scale) / demo.money.round) * demo.money.round;
  const costs = [seats * 45_000, 900_000 + seats * 16_000, seats * 18_000].map(money);
  costs.push(money((costs[0]! + costs[1]! + costs[2]!) / demo.money.scale / 10));
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  // Spaces by hand: number formatting of the server and the browser can differ.
  const show = (value: number) => {
    const digits = String(value).replace(/\B(?=(\d{3})+$)/g, demo.money.sign === "$" ? "," : "\u00a0");
    return demo.money.sign === "$" ? `$${digits}` : `${digits}\u00a0${demo.money.sign}`;
  };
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
