import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowUpRight, Copy, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { linkSigns, type LinkSign } from "@/lib/link-check";
import { chatTarget } from "@/lib/chat-links";
import { useLang, useTx } from "@/lib/lang";
import { ui } from "@/lib/i18n";
export const Route = createFileRoute("/out")({
  validateSearch: (search: Record<string, unknown>) => ({
    url: typeof search.url === "string" ? search.url : "",
  }),
  head: () => ({
    meta: [{ title: "VVVion · Внешняя ссылка" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: Outbound,
});
const SIGNS: Record<LinkSign, { ru: string; en: string; kk: string }> = {
  plain: { ru: "Соединение без шифрования: не вводите там пароли и данные карты", en: "The connection is not encrypted: do not enter passwords or card details there", kk: "Байланыс шифрланбаған: онда құпиясөз бен карта деректерін енгізбеңіз" },
  puny: { ru: "В адресе буквы другого алфавита, похожие на обычные", en: "The address has letters of another alphabet that look like ordinary ones", kk: "Мекенжайда кәдімгіге ұқсас басқа әліпби әріптері бар" },
  ip: { ru: "Вместо имени сайта стоят цифры", en: "There are numbers in place of the site name", kk: "Сайт атауының орнында сандар тұр" },
  port: { ru: "Необычный порт в адресе", en: "An unusual port in the address", kk: "Мекенжайда әдеттен тыс порт" },
  short: { ru: "Короткая ссылка: куда она ведёт на самом деле, заранее не видно", en: "A short link: where it really leads cannot be seen beforehand", kk: "Қысқа сілтеме: нақты қайда апаратыны алдын ала көрінбейді" },
  file: { ru: "Ссылка сразу скачивает программу. Открывайте, только если ждали этот файл", en: "The link downloads a program at once. Open it only if you expected this file", kk: "Сілтеме бірден бағдарлама жүктейді. Осы файлды күтсеңіз ғана ашыңыз" },
  deep: { ru: "Слишком длинное имя сайта. Смотрите на его последнюю часть", en: "The site name is too long. Look at its last part", kk: "Сайт атауы тым ұзын. Соңғы бөлігіне қараңыз" },
  like: { ru: "Имя похоже на известный сайт, но это не он", en: "The name looks like a well-known site, but it is not that site", kk: "Атауы белгілі сайтқа ұқсайды, бірақ ол емес" },
};
export function Outbound() {
  const { url } = Route.useSearch();
  const target = chatTarget(url);
  const [left, setLeft] = useState(5);
  const lang = useLang(), tx = useTx();
  const signs = target && !target.internal ? linkSigns(target.url) : [];
  useEffect(() => {
    setLeft(5);
    const end = Date.now() + 5000;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [url]);
  return (
    <main className="grid min-h-dvh place-items-center bg-bg p-4">
      <section className="w-full max-w-md rounded-3xl border border-line bg-elev p-5 shadow-[var(--shadow)]">
        <span className="grid size-14 place-items-center rounded-2xl bg-accent/10 text-accent">
          {signs.length ? <ShieldAlert className="size-7" /> : <ShieldCheck className="size-7" />}
        </span>
        <p className="mt-4 text-xs tracking-widest text-accent">VVVION SPACE</p>
        <h1 className="mt-2 text-xl font-semibold">{ui(lang, "externalTitle")}</h1>
        <p className="mt-3 text-sm leading-6 text-muted">{ui(lang, "externalNote")}</p>
        {target ? <p className="mt-4 break-all text-lg font-medium" dir="ltr">{target.host}</p> : null}
        <div className="mt-2 flex items-start gap-2 rounded-2xl border border-line bg-bg p-3">
          <p className="max-h-32 min-w-0 flex-1 overflow-y-auto break-all text-sm" dir="ltr">
            {target?.url || ui(lang, "externalInvalid")}
          </p>
          {target ? (
            <button
              type="button"
              className="press -m-2 grid size-11 shrink-0 place-items-center rounded-xl text-muted"
              aria-label={tx({ ru: "Скопировать адрес", en: "Copy the address", kk: "Мекенжайды көшіру" })}
              onClick={() =>
                void navigator.clipboard.writeText(target.url).then(
                  () => toast(tx({ ru: "Адрес скопирован", en: "Address copied", kk: "Мекенжай көшірілді" })),
                  () => toast.error(tx({ ru: "Не удалось скопировать", en: "Could not copy", kk: "Көшіру мүмкін болмады" })),
                )
              }
            >
              <Copy className="size-4" />
            </button>
          ) : null}
        </div>
        {signs.length ? (
          <ul className="mt-3 space-y-2 rounded-2xl bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] p-3 text-sm leading-5">
            {signs.map((sign) => <li key={sign}>{tx(SIGNS[sign])}</li>)}
          </ul>
        ) : null}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            className="press flex min-h-12 items-center justify-center rounded-2xl border border-line px-3 text-sm"
            onClick={() =>
              window.history.length > 1 ? window.history.back() : window.location.assign("/")
            }
          >
            {ui(lang, "composerBack")}
          </button>
          {target ? (
            <a
              href={left ? undefined : target.internal ? target.href : target.url}
              aria-disabled={left > 0}
              tabIndex={left ? -1 : 0}
              rel="noreferrer noopener nofollow"
              className={
                "press flex min-h-12 items-center justify-center gap-1 rounded-2xl bg-accent px-3 text-sm font-medium text-accent-fg " +
                (left ? "opacity-50" : "")
              }
            >
              {left ? (
                `${ui(lang, "externalWait")} ${left}`
              ) : (
                <>
                  {ui(lang, "externalContinue")}
                  <ArrowUpRight className="size-4" />
                </>
              )}
            </a>
          ) : null}
        </div>
      </section>
    </main>
  );
}
