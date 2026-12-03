import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { rememberBearer } from "@/lib/auth/client";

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
      try {
        const response = await request("poll", { code, proof }, controller.signal);
        if (controller.signal.aborted) return;
        if (response.status === 409) {
          window.location.reload();
          return;
        }
        if (response.status === 404) {
          end("Срок действия кода истёк");
          return;
        }
        if (response.ok && (await response.json()).status === "signed-in") {
          rememberBearer(null);
          window.location.reload();
          return;
        }
      } catch {
        // A brief connection interruption can be retried until expiry.
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void poll({ code, proof }), 2500);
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
      timer = window.setTimeout(() => void poll(next), 2500);
    }).catch(() => {
      if (!controller.signal.aborted) end("Не удалось получить QR-код");
    });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
  }, [attempt]);

  const image = challenge && `data:image/svg+xml,${encodeURIComponent(renderSVG(
    `vvvion://desktop-login?code=${challenge.code}`, { border: 4, whiteColor: "#fff", blackColor: "#111" },
  ))}`;

  return (
    <section className="grid justify-items-center gap-3 p-3 text-center">
      <h2 className="text-xl font-medium">Вход по QR-коду</h2>
      {challenge && image ? <>
        <img src={image} alt="QR-код для входа в VVVion Space на Windows" className="size-44 rounded-xl bg-white" />
        <p className="text-sm text-muted">Откройте VVVion Space на Android и выберите «Вход на компьютере». Отсканируйте QR-код и сверьте цифры на обоих экранах.</p>
        <strong className="font-mono text-lg tracking-widest">{challenge.displayCode}</strong>
      </> : <p role="status" className="text-sm text-muted">{message || "Получаем QR-код…"}</p>}
      <div className="flex gap-2">
        <button type="button" className="press min-h-11 rounded-xl border border-line px-3" onClick={onBack}>Другой способ входа</button>
        {message && <button type="button" className="press min-h-11 rounded-xl border border-line px-3" onClick={() => { setMessage(""); setAttempt((value) => value + 1); }}>Получить новый код</button>}
      </div>
    </section>
  );
}
