import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, QrCode } from "lucide-react";
import { useTx } from "@/lib/lang";
import { desktopHas } from "@/lib/app-bridge";
import { DesktopQrSignIn, QrPanel } from "./desktop-qr-sign-in";
import { Mark } from "./mark";
import { Wordmark } from "./wordmark";
import "./login-stage.css";

/** Pictures behind the sign-in, drawn for VVVion: /login/<name>-w.webp for a wide window, -p for a phone. */
export const LOGIN_ART = ["chip", "hall", "wafer", "keys", "city", "dish"] as const;
const CHANGE_MS = 14_000;

/** One picture at a time, another one on every visit. The next is loaded before it is shown; a person who asks for less motion keeps the first. */
function Backdrop() {
  const [shown, setShown] = useState<number[]>([]);
  useEffect(() => {
    let last = -1;
    try { last = Number(sessionStorage.getItem("vv-login-art") ?? -1); } catch { /* private mode */ }
    let now = Math.floor(Math.random() * LOGIN_ART.length);
    if (now === last) now = (now + 1) % LOGIN_ART.length;
    const keep = (index: number) => { try { sessionStorage.setItem("vv-login-art", String(index)); } catch { /* private mode */ } };
    setShown([now]); keep(now);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.matches(".vv-reduce-motion, .vv-lowend") || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const next = (now + 1 + Math.floor(Math.random() * (LOGIN_ART.length - 1))) % LOGIN_ART.length;
      const image = new Image();
      image.onload = () => { now = next; keep(next); setShown((old) => [...old.slice(-1), next]); };
      image.src = source(next, window.innerWidth / window.innerHeight < .9);
    }, CHANGE_MS);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="lgs-art" aria-hidden="true">
      {shown.map((index) => (
        <picture key={index}>
          <source media="(max-aspect-ratio: 9/10)" srcSet={source(index, true)} />
          <img src={source(index, false)} alt="" decoding="async" draggable={false} />
        </picture>
      ))}
    </div>
  );
}
const source = (index: number, tall: boolean) => `/login/${LOGIN_ART[index]}-${tall ? "p" : "w"}.webp`;

/** The whole window of signing in: the form, and beside it a code for the phone. On a phone the code opens in place of the form, for signing in from another phone. */
export function LoginStage({ onBack, backLabel, corner, lead, next, children }: { onBack?: () => void; backLabel?: string; corner?: ReactNode; lead?: string; next?: string; children: ReactNode }) {
  const tx = useTx();
  const [wide, setWide] = useState(false);
  const [qr, setQr] = useState(false);
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => { note.current?.focus(); }, []);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 56rem)");
    const read = () => setWide(media.matches);
    read();
    media.addEventListener("change", read);
    return () => media.removeEventListener("change", read);
  }, []);
  // The app signs in by itself: a code for it inside it makes no sense.
  const inApp = typeof navigator !== "undefined" && /\bvvvionApp\//.test(navigator.userAgent) && !desktopHas("bars");
  return (
    <div className="lgs">
      <Backdrop />
      <div className="lgs-scroll">
        <header className="lgs-head">
          {onBack ? <button type="button" className="press lgs-back" data-site-nav="home" onClick={onBack}><ChevronLeft aria-hidden="true" /><span>{backLabel}</span></button> : <span />}
          {corner}
        </header>
        <div className="lgs-brand"><Mark size={44} /><Wordmark large /></div>
        <div className="lgs-card" data-wide={wide && !inApp ? "" : undefined}>
          <section className="lgs-form">
            {lead ? <p ref={note} tabIndex={-1} className="mb-3 text-sm text-muted" style={{ outline: "none" }}>{lead}</p> : null}
            {qr && !wide ? <DesktopQrSignIn next={next} onBack={() => setQr(false)} /> : children}
            {!wide && !qr && !inApp ? <button type="button" className="press lgs-qr" onClick={() => setQr(true)}><QrCode className="size-5 text-accent" aria-hidden="true" />{tx({ ru: "Войти по QR с другого телефона", en: "Sign in with a QR from another phone", kk: "Басқа телефоннан QR арқылы кіру" })}</button> : null}
          </section>
          {wide && !inApp ? (
            <section className="lgs-side" aria-label={tx({ ru: "Вход по QR-коду", en: "Sign in with a QR code", kk: "QR-кодпен кіру" })}>
              <h2>{tx({ ru: "Быстрее с телефона", en: "Quicker with the phone", kk: "Телефонмен жылдамырақ" })}</h2>
              <QrPanel next={next} />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
