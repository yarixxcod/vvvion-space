import { useEffect, useMemo, useState } from "react";
import { rememberBearer } from "@/lib/auth/client";
import { Check, RefreshCw } from "lucide-react";
import "./desktop-qr.css";
import { qrArt } from "@/lib/auth/qr-art";

type Challenge = { code: string; proof: string; displayCode: string; ttlSeconds: number };

async function request(endpoint: "start" | "poll", body: object, signal: AbortSignal) {
  return fetch(`/api/auth/desktop-qr/${endpoint}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export function DesktopQrSignIn({ onBack }: { onBack: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let expiry: number | undefined;
    const end = (text: string) => {
      setChallenge(null);
      setMessage(text);
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
    const poll = async ({ code, proof }: Pick<Challenge, "code" | "proof">) => {
      let pause = 2500;
      try {
        const response = await request("poll", { code, proof, wait: true }, controller.signal);
        if (controller.signal.aborted) return;
        if (response.status === 409) {
          window.location.reload();
          return;
        }
        if (response.status === 404) {
          end("Срок действия кода истёк");
          return;
        }
        // The server holds the request, so the next one goes out at once; an error waits a little.
        if (response.ok) pause = 250;
        if (response.ok && (await response.json()).status === "signed-in") {
          setDone(true);
          rememberBearer(null);
          window.location.reload();
          return;
        }
      } catch {
        // A brief connection interruption can be retried until expiry.
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void poll({ code, proof }), pause);
    };
    void request("start", {}, controller.signal).then(async (response) => {
      if (response.status === 409) {
        window.location.reload();
        return;
      }
      if (!response.ok) throw new Error();
      const next = await response.json() as Challenge;
      if (controller.signal.aborted) return;
      setChallenge(next);
      expiry = window.setTimeout(() => end("Срок действия кода истёк"), next.ttlSeconds * 1000);
      timer = window.setTimeout(() => void poll(next), 600);
    }).catch(() => {
      if (!controller.signal.aborted) end("Не удалось получить QR-код");
    });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
  }, [attempt]);

  const image = useMemo(() => challenge && `data:image/svg+xml,${encodeURIComponent(qrArt(`vvvion://desktop-login?code=${challenge.code}`))}`, [challenge]);

  return (
    <section className="grid justify-items-center gap-4 p-3 text-center">
      <h2 className="font-serif text-2xl tracking-tight">Вход по QR-коду</h2>
      <div className="qr-card" data-state={done ? "done" : image ? "ready" : message ? "ended" : "wait"}>
        {image ? <img src={image} alt="QR-код для входа в VVVion Space на компьютере" /> : null}
        {!image && message ? (
          <button type="button" className="press qr-again" onClick={() => { setMessage(""); setAttempt((value) => value + 1); }}>
            <RefreshCw className="size-6" aria-hidden="true" />
            <span>Обновить код</span>
          </button>
        ) : null}
        {done ? <span className="qr-done" aria-hidden="true"><Check className="size-10" /></span> : null}
      </div>
      {challenge ? <>
        <div className="qr-time" aria-hidden="true"><i key={challenge.code} style={{ animationDuration: `${challenge.ttlSeconds}s` }} /></div>
        <p className="qr-digits" aria-label={`Код ${challenge.displayCode}`}>{[...challenge.displayCode].map((digit, index) => <span key={index} aria-hidden="true">{digit}</span>)}</p>
        <p className="max-w-xs text-sm text-muted">На телефоне: удерживайте значок VVVion и выберите «Вход на ПК». Наведите камеру и сверьте цифры.</p>
      </> : <p role="status" className="text-sm text-muted">{message || "Получаем QR-код…"}</p>}
      <button type="button" className="press min-h-11 rounded-xl border border-line px-4" onClick={onBack}>Другой способ входа</button>
    </section>
  );
}
