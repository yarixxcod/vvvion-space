import { ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AltchaWidgetElement } from "altcha";
import "altcha/altcha.css";
import { useLang } from "@/lib/lang";

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- React custom-element JSX type augmentation.
  namespace JSX {
    interface IntrinsicElements {
      "altcha-widget": React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
    }
  }
}

export function HumanCheck({ resetKey = 0, onPayload }: { resetKey?: number; onPayload: (payload: string) => void }) {
  const lang = useLang();
  const ref = useRef<AltchaWidgetElement | null>(null);
  const onPayloadRef = useRef(onPayload);
  const [insecure, setInsecure] = useState(false);
  onPayloadRef.current = onPayload;

  useEffect(() => {
    if (!window.isSecureContext) {
      setInsecure(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    let live = true;
    const onState = (event: Event) => {
      const detail = (event as CustomEvent<{ state?: string; payload?: string | null }>).detail;
      if (detail?.state === "verified" && detail.payload) onPayloadRef.current(detail.payload);
      else if (detail?.state === "error" || detail?.state === "expired" || detail?.state === "unverified") onPayloadRef.current("");
    };
    el.addEventListener("statechange", onState);
    void (async () => {
      await import("altcha");
      if (lang === "en") await import("altcha/i18n/en");
      else if (lang === "kk") await import("altcha/i18n/kk");
      else await import("altcha/i18n/ru");
      if (!live) return;
      const code = lang === "en" ? "en" : lang === "kk" ? "kk" : "ru";
      await el.configure({
        challenge: "/api/captcha",
        hideFooter: true,
        hideLogo: true,
        language: code,
        name: "proof",
      });
    })();
    return () => {
      live = false;
      el.removeEventListener("statechange", onState);
    };
  }, [lang, resetKey]);

  if (insecure) {
    const copy = {
      ru: "Подтверждение открывается только по защищённому адресу сайта.",
      en: "Verification is available only over a secure connection.",
      kk: "Растау тек қауіпсіз қосылым арқылы қолжетімді.",
    };
    return <p className="text-xs text-faint">{copy[lang]}</p>;
  }

  const title = { ru: "Проверка безопасности", en: "Security check", kk: "Қауіпсіздік тексерісі" };
  return (
    <div className="human-check rounded-2xl border border-line bg-elev p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        <span className="grid size-7 place-items-center rounded-lg bg-subtle text-accent">
          <ShieldCheck aria-hidden="true" className="size-4" />
        </span>
        {title[lang]}
      </div>
      <altcha-widget key={resetKey} ref={ref} />
    </div>
  );
}
