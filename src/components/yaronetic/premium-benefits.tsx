import { Bot, Braces, Crown, Database, Sparkles } from "lucide-react";
import { type getMyChatQuota } from "@/lib/social/limits";
import { PREMIUM_REQUEST_MULTIPLIER, PREMIUM_TOKEN_MULTIPLIER } from "@/lib/social/ai-plan";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";

export type ChatQuotaSnapshot = Awaited<ReturnType<typeof getMyChatQuota>>;

export function PremiumBenefits({ quota, compact = false }: { quota: ChatQuotaSnapshot | null; compact?: boolean }) {
  const tx = useTx();
  const number = new Intl.NumberFormat(uiLocale(useLang()));
  const dash = "—";
  const unconfigured = tx({ ru: "Не задан", en: "Not set", kk: "Орнатылмаған" });
  function limits(current: number | null | undefined, factor: number) {
    if (current === undefined || !quota) return [dash, dash];
    if (current === null) return [unconfigured, unconfigured];
    return [number.format(quota.premium ? Math.floor(current / factor) : current), number.format(quota.premium ? current : current * factor)];
  }
  const features = [
    [Bot, tx({ ru: "Запросы к ИИ", en: "AI requests", kk: "ЖИ сұраулары" }), ...limits(quota?.requests.base, PREMIUM_REQUEST_MULTIPLIER)],
    [Sparkles, tx({ ru: "Токены ИИ", en: "AI tokens", kk: "ЖИ токендері" }), ...limits(quota?.tokens.base, PREMIUM_TOKEN_MULTIPLIER)],
    [Braces, tx({ ru: "Forge и модели Premium", en: "Forge and Premium models", kk: "Forge және Premium модельдері" }), dash, tx({ ru: "Доступны", en: "Included", kk: "Қолжетімді" })],
    [Database, tx({ ru: "Доп. место на обычном диске", en: "Extra space on your Disk", kk: "Дискідегі қосымша орын" }), dash, tx({ ru: "+500 МБ", en: "+500 MB", kk: "+500 МБ" })],
    [Crown, tx({ ru: "Персонажи и рамка Premium", en: "Characters and Premium border", kk: "Кейіпкерлер және Premium жиегі" }), dash, tx({ ru: "Включены", en: "Included", kk: "Қосылған" })],
  ] as const;
  return (
    <div className={compact ? "px-4 pt-4 pb-3" : "px-4 pt-4 pb-5 sm:px-5"}>
      <div className="rounded-2xl border border-line bg-bg/55">
        <table className="w-full table-fixed border-collapse text-left text-xs sm:text-sm">
          <caption className="sr-only">{tx({ ru: "Сравнение тарифов Free и Premium", en: "Free and Premium plan comparison", kk: "Free және Premium тарифтерін салыстыру" })}</caption>
          <colgroup><col className="w-[44%]" /><col className="w-[26%]" /><col className="w-[30%]" /></colgroup>
          <thead>
            <tr className="border-b border-line text-muted">
              <th scope="col" className="px-2 py-2.5 font-medium sm:px-3">{tx({ ru: "Возможности", en: "Features", kk: "Мүмкіндіктер" })}</th>
              <th scope="col" className="px-1.5 py-2.5 text-center font-medium">Free</th>
              <th scope="col" className="px-1.5 py-2.5 text-center font-semibold text-accent">Premium</th>
            </tr>
          </thead>
          <tbody>
            {features.map(([Icon, title, free, premium]) => (
              <tr key={title} className="border-b border-line last:border-0">
                <th scope="row" className="px-2 py-2.5 font-medium break-words sm:px-3">
                  <span className="flex items-center gap-2"><Icon className="hidden size-3.5 shrink-0 text-muted sm:block" aria-hidden="true" />{title}</span>
                </th>
                <td className="px-1.5 py-2.5 text-center text-muted tabular-nums break-words">{free}</td>
                <td className="bg-accent/8 px-1.5 py-2.5 text-center font-semibold text-fg tabular-nums break-words">{premium}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-muted">
        {tx({
          ru: "Лимиты встроенного ИИ считаются за последние 24 часа, без пакетов. Forge доступен с Premium; список моделей настраивает администратор. Connect и Мегадиск приобретаются отдельно.",
          en: "Built-in AI limits use a rolling 24-hour window and exclude boosts. Forge requires Premium; its model list is configured by the administrator. Connect and Megadisk are sold separately.",
          kk: "Кірістірілген ЖИ лимиттері соңғы 24 сағатқа есептеледі, пакеттер қосылмаған. Forge үшін Premium қажет; модельдер тізімін әкімші баптайды. Connect пен Мегадиск бөлек сатылады.",
        })}
      </p>
    </div>
  );
}
