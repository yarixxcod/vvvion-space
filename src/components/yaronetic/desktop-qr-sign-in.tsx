import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { rememberBearer } from "@/lib/auth/client";
import { qrArt } from "@/lib/auth/qr-art";
import { useTx } from "@/lib/lang";
import "./desktop-qr.css";

type Challenge = { code: string; proof: string; displayCode: string; ttlSeconds: number };
/** So many codes in a row are renewed by themselves; then the page waits for the person. */
const RENEWALS = 4;

async function request(endpoint: "start" | "poll", body: object, signal: AbortSignal) {
  return fetch(`/api/auth/desktop-qr/${endpoint}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

/** A code for the phone, renewed while the page is looked at. "next" is where the person goes after it. */
export function QrPanel({ next, className = "" }: { next?: string; className?: string }) {
  const tx = useTx();
  const [attempt, setAttempt] = useState(0);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [state, setState] = useState<"wait" | "ready" | "expired" | "failed" | "done">("wait");
  const renewed = useRef(0);
  const where = useRef(next);
  where.current = next;

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let expiry: number | undefined;
    const enter = () => { if (where.current) window.location.replace(where.current); else window.location.reload(); };
    const stop = () => { controller.abort(); window.clearTimeout(timer); window.clearTimeout(expiry); };
    const end = (why: "expired" | "failed") => {
      stop();
      setChallenge(null);
      if (why === "expired" && !document.hidden && renewed.current < RENEWALS) { renewed.current += 1; setState("wait"); setAttempt((value) => value + 1); } else setState(why);
    };
    const poll = async ({ code, proof }: Pick<Challenge, "code" | "proof">) => {
      let pause = 2500;
      try {
        const response = await request("poll", { code, proof, wait: true }, controller.signal);
        if (controller.signal.aborted) return;
        if (response.status === 409) { enter(); return; }
        if (response.status === 404) { end("expired"); return; }
        // The server holds the request, so the next one goes out at once; an error waits a little.
        if (response.ok) pause = 250;
        if (response.ok && (await response.json()).status === "signed-in") {
          window.clearTimeout(expiry);
          setState("done");
          rememberBearer(null);
          enter();
          return;
        }
      } catch {
        // A brief connection interruption can be retried until expiry.
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void poll({ code, proof }), pause);
    };
    void request("start", {}, controller.signal).then(async (response) => {
      if (response.status === 409) { enter(); return; }
      if (!response.ok) throw new Error();
      const made = await response.json() as Challenge;
      if (controller.signal.aborted) return;
      setChallenge(made);
      setState("ready");
      expiry = window.setTimeout(() => end("expired"), made.ttlSeconds * 1000);
      timer = window.setTimeout(() => void poll(made), 600);
    }).catch(() => { if (!controller.signal.aborted) end("failed"); });
    return stop;
  }, [attempt]);

  const image = useMemo(() => challenge && `data:image/svg+xml,${encodeURIComponent(qrArt(`vvvion://desktop-login?code=${challenge.code}`))}`, [challenge]);
  const again = () => { renewed.current = 0; setState("wait"); setAttempt((value) => value + 1); };

  return (
    <div className={`grid justify-items-center gap-4 text-center ${className}`}>
      <div className="qr-card" data-state={state === "done" ? "done" : image ? "ready" : state === "wait" ? "wait" : "ended"}>
        {image ? <img src={image} alt={tx({ ru: "QR-код для входа в VVVion", en: "QR code to sign in to VVVion", kk: "VVVion-ға кіруге арналған QR-код" })} /> : null}
        {!image && (state === "expired" || state === "failed") ? (
          <button type="button" className="press qr-again" onClick={again}>
            <RefreshCw className="size-6" aria-hidden="true" />
            <span>{tx({ ru: "Обновить код", en: "New code", kk: "Кодты жаңарту" })}</span>
          </button>
        ) : null}
        {state === "done" ? <span className="qr-done" aria-hidden="true"><Check className="size-10" /></span> : null}
      </div>
      {challenge ? <>
        <div className="qr-time" aria-hidden="true"><i key={challenge.code} style={{ animationDuration: `${challenge.ttlSeconds}s` }} /></div>
        <p className="qr-digits" aria-label={`${tx({ ru: "Код", en: "Code", kk: "Код" })} ${challenge.displayCode}`}>{[...challenge.displayCode].map((digit, index) => <span key={index} aria-hidden="true">{digit}</span>)}</p>
      </> : null}
      <p role="status" className="max-w-xs text-sm leading-relaxed text-muted">{state === "done" ? tx({ ru: "Готово, входим…", en: "Done, signing in…", kk: "Дайын, кіреміз…" }) : state === "failed" ? tx({ ru: "Код не загрузился. Проверьте интернет.", en: "The code did not load. Check the connection.", kk: "Код жүктелмеді. Интернетті тексеріңіз." })
        : state === "expired" ? tx({ ru: "Код устарел. Нажмите, чтобы получить новый.", en: "The code has expired. Press to get a new one.", kk: "Код ескірді. Жаңасын алу үшін басыңыз." })
        : tx({ ru: "В приложении VVVion откройте Профиль и нажмите значок сканера. Наведите камеру и сверьте цифры.", en: "In the VVVion app open Profile and tap the scanner. Point the camera and compare the digits.", kk: "VVVion қолданбасында Профильді ашып, сканерді басыңыз. Камераны бағыттап, сандарды салыстырыңыз." })}</p>
    </div>
  );
}

export function DesktopQrSignIn({ onBack, next }: { onBack: () => void; next?: string }) {
  const tx = useTx();
  return (
    <section className="grid justify-items-center gap-4 p-3 text-center">
      <h2 className="text-2xl font-semibold tracking-tight">{tx({ ru: "Вход по QR-коду", en: "Sign in with a QR code", kk: "QR-кодпен кіру" })}</h2>
      <QrPanel next={next} />
      <button type="button" className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={onBack}>{tx({ ru: "Другой способ входа", en: "Another way to sign in", kk: "Басқа тәсілмен кіру" })}</button>
    </section>
  );
}
