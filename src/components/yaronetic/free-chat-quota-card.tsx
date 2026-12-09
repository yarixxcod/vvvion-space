import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";
import { freeQuotaTime, type FreeChatQuota } from "@/lib/ai/free-chat-quota";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";

export function FreeChatQuotaCard({
  quota,
  onRetry,
}: {
  quota: FreeChatQuota;
  onRetry?: () => void;
}) {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const resetAt = quota.resetAt;
  // A deterministic first render avoids mismatching the server and browser timezone.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (resetAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      const current = Date.now();
      setNow(current);
      if (resetAt === null || current >= resetAt) return;
      const remaining = resetAt - current;
      timer = setTimeout(update, Math.min(remaining, remaining % 60_000 || 60_000) + 10);
    }
    update();
    document.addEventListener("visibilitychange", resume);
    function resume() {
      clearTimeout(timer);
      if (!document.hidden) update();
    }
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [resetAt]);

  const time = freeQuotaTime(resetAt, now ?? resetAt ?? 0);
  const elapsed = now !== null && time.kind === "elapsed";
  const title = elapsed
    ? tx({
        ru: "Можно попробовать снова",
        en: "You can try again",
        kk: "Қайта байқап көріңіз",
      })
    : tx({
        ru: "Лимит бесплатного чата исчерпан",
        en: "Free chat limit reached",
        kk: "Тегін чат лимиті аяқталды",
      });
  const format = (value: number, unit: "hour" | "minute") =>
    new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value);
  const remaining =
    time.kind === "waiting"
      ? [
          time.hours ? format(time.hours, "hour") : "",
          time.minutes ? format(time.minutes, "minute") : "",
        ]
          .filter(Boolean)
          .join(" ")
      : "";
  return (
    <div
      role="status"
      className="mt-2 flex w-full min-w-0 max-w-xl items-start gap-3 rounded-2xl border border-line bg-elev p-3.5 sm:p-4"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
        <Clock3 className="size-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-snug">{title}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          {elapsed ? (
            tx({
              ru: "Расчётное время сброса прошло. Можно повторить запрос.",
              en: "The estimated reset time has passed. You can retry your request.",
              kk: "Болжалды қалпына келу уақыты өтті. Сұрауды қайталай аласыз.",
            })
          ) : remaining ? (
            <>
              {tx({
                ru: "Новые запросы через",
                en: "New requests available in",
                kk: "Жаңа сұрауларға дейін",
              })}{" "}
              <strong className="font-semibold tabular-nums text-current">{remaining}</strong>
              {resetAt !== null ? (
                <>
                  {" "}
                  ·{" "}
                  <time dateTime={new Date(resetAt).toISOString()}>
                    {new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(
                      resetAt,
                    )}
                  </time>
                </>
              ) : null}
            </>
          ) : resetAt === null ? (
            tx({
              ru: "Время возобновления не определено.",
              en: "No reset time is available.",
              kk: "Қалпына келу уақыты белгісіз.",
            })
          ) : (
            tx({
              ru: "Проверяем время сброса…",
              en: "Checking reset time…",
              kk: "Қалпына келу уақыты тексерілуде…",
            })
          )}
        </p>
        {elapsed && onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="press mt-2 min-h-11 rounded-xl border border-line px-3 text-sm font-semibold"
          >
            {tx({ ru: "Повторить запрос", en: "Try again", kk: "Қайталап көру" })}
          </button>
        ) : null}
      </div>
    </div>
  );
}
