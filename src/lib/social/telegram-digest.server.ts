import { getSql, withTransaction } from "@/lib/db";
import { DEFAULT_TZ, validTz } from "@/lib/calendar/time";
import { digestClock, digestCommand, digestSlot } from "./telegram-digest";
import { say } from "./telegram.server";

type Pref = {
  user_id: string;
  chat_id: string;
  consent_id: string;
  minute_of_day: number;
  tz: string;
  weather: boolean;
  bot_username: string;
};
const HELP = "Дайджест: /digest on → каждый день в 08:00 по поясу календаря (по умолчанию Азия/Алматы).\n"
  + "Выбрать время и пояс: /digest on 08:30 Asia/Almaty.\n"
  + "Добавить погоду по последнему сохранённому городу: /digest on 08:30 Asia/Almaty weather. Название города будет отправлено сервису погоды.\n"
  + "/digest status — состояние; /digest off — отключить.";

export async function configureTelegramDigest(token: string, chatId: string, userId: string, arg: string) {
  const command = digestCommand(arg);
  if (command.action === "help") return say(token, chatId, HELP);
  const sql = await getSql();
  if (command.action === "off") {
    await sql`delete from telegram_digest_prefs where user_id = ${userId} and chat_id = ${chatId}`;
    return say(token, chatId, "Ежедневный дайджест выключен.");
  }
  if (command.action === "on") {
    const [calendar] = command.tz ? [] : await sql<{ tz: string }>`select tz from calendar_prefs where user_id = ${userId}`;
    const tz = command.tz || (calendar?.tz && validTz(calendar.tz) ? calendar.tz : DEFAULT_TZ);
    const next = digestSlot(new Date(), { minute: command.minute, tz }).first.toISOString();
    const saved = await sql<{ user_id: string }>`
      insert into telegram_digest_prefs (user_id, chat_id, consent_id, minute_of_day, tz, weather, next_run_at)
      select user_id, chat_id, ${crypto.randomUUID()}, ${command.minute}, ${tz}, ${command.weather}, ${next}::timestamptz
      from telegram_links where user_id = ${userId} and chat_id = ${chatId}
      on conflict (user_id) do update set chat_id = excluded.chat_id, consent_id = excluded.consent_id,
        minute_of_day = excluded.minute_of_day, tz = excluded.tz, weather = excluded.weather,
        next_run_at = excluded.next_run_at
      returning user_id`;
    if (!saved.length) return say(token, chatId, "Привязка изменилась. Откройте настройки профиля на сайте.");
  }
  const [pref] = await sql<Pref>`select minute_of_day, tz, weather from telegram_digest_prefs
    where user_id = ${userId} and chat_id = ${chatId}`;
  if (!pref) return say(token, chatId, "Дайджест выключен.\n\n" + HELP);
  const status = process.env.TELEGRAM_DIGEST_ENABLED === "1" ? "" : "\nФоновая отправка сейчас не запущена владельцем сайта.";
  return say(token, chatId, `Дайджест включён на ${digestClock(pref.minute_of_day)} (${pref.tz}). Погода: ${pref.weather ? "да" : "нет"}.${status}\n/digest off — отключить.`);
}

function withinBudget<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work.catch(() => fallback),
    new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), 12_000); }),
  ]).finally(() => clearTimeout(timer));
}

function cleanLine(value: string) {
  return value.replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").trim().slice(0, 240);
}

let running = false;
/** Called only by the authenticated push cron. Default-off and limited to a small batch. */
export async function runTelegramDigest(now = new Date(), signal?: AbortSignal) {
  if (process.env.TELEGRAM_DIGEST_ENABLED !== "1" || running || signal?.aborted) return 0;
  running = true;
  try {
    const sql = await getSql();
    const due = await sql<Pref>`
      select p.user_id, p.chat_id, p.consent_id, p.minute_of_day, p.tz, p.weather, b.username as bot_username
      from telegram_digest_prefs p
      join telegram_links l on l.user_id = p.user_id and l.chat_id = p.chat_id
      join telegram_bot b on b.id = 1 and b.token <> ''
      left join members m on m.user_id = p.user_id
      where p.next_run_at <= ${now.toISOString()}::timestamptz and m.banned_at is null
      order by p.next_run_at, p.user_id limit 6`;
    if (!due.length) return 0;
    const [{ fetchNews }, { fetchWttr }, { fetchFx }, { listOccurrences }] = await Promise.all([
      import("@/lib/news/service"), import("@/lib/weather/service"), import("@/lib/fx/service"),
      import("@/lib/calendar/sql.server"),
    ]);
    let publicBrief: Promise<[Awaited<ReturnType<typeof fetchNews>>, Awaited<ReturnType<typeof fetchFx>> | null]> | undefined;
    const weatherCache = new Map<string, ReturnType<typeof fetchWttr>>();
    const accepted = await Promise.allSettled(due.map(async (pref) => {
      if (!validTz(pref.tz) || signal?.aborted) return false;
      const slot = digestSlot(now, { minute: pref.minute_of_day, tz: pref.tz });
      const claimed = await withTransaction(async (tx) => {
        const update = await tx<{ user_id: string }>`
          update telegram_digest_prefs set next_run_at = ${slot.first.toISOString()}::timestamptz
          where user_id = ${pref.user_id} and consent_id = ${pref.consent_id}
            and next_run_at <= ${now.toISOString()}::timestamptz returning user_id`;
        if (!update.length || !slot.ready) return false;
        const receipt = await tx<{ user_id: string }>`
          insert into telegram_digest_claims (user_id, local_day)
          values (${pref.user_id}, ${slot.localDay}::date)
          on conflict do nothing returning user_id`;
        return receipt.length > 0;
      });
      if (!claimed || signal?.aborted) return false;
      const sky = async () => {
        if (!pref.weather) return null;
        const [watch] = await sql<{ city: string }>`select city from weather_cities where user_id = ${pref.user_id}
          order by added_at desc, city limit 1`;
        if (!watch?.city) return null;
        let reading = weatherCache.get(watch.city);
        if (!reading) {
          reading = fetchWttr(watch.city);
          weatherCache.set(watch.city, reading);
        }
        return reading.catch(() => null);
      };
      publicBrief ??= Promise.all([
        withinBudget<Awaited<ReturnType<typeof fetchNews>>>(fetchNews(["KZ"]), []),
        withinBudget<Awaited<ReturnType<typeof fetchFx>> | null>(fetchFx("USD"), null),
      ]);
      const [[news, fx], weather, calendar] = await Promise.all([
        publicBrief, withinBudget(sky(), null),
        withinBudget(listOccurrences(pref.user_id, slot.dayStart.toISOString(), slot.dayEnd.toISOString()), null),
      ]);
      if (signal?.aborted) return false;
      // Recheck after fetching: no delivery after unlink, ban, bot swap, or opt-out while composing.
      const [recipient] = await sql<{ token: string }>`
        select b.token from telegram_digest_prefs p
        join telegram_links l on l.user_id = p.user_id and l.chat_id = p.chat_id
        join telegram_bot b on b.id = 1 and b.username = ${pref.bot_username} and b.token <> ''
        left join members m on m.user_id = p.user_id
        where p.user_id = ${pref.user_id} and p.consent_id = ${pref.consent_id}
          and p.chat_id = ${pref.chat_id} and m.banned_at is null`;
      if (!recipient || signal?.aborted) return false;
      const lines = [`VVVion · дайджест · ${slot.localDay}`];
      if (calendar?.events) lines.push(`Событий в календаре сегодня: ${calendar.events.length}.`);
      if (weather) lines.push(`Погода: ${cleanLine(weather.city)}, ${weather.temp} °C. ${cleanLine(weather.desc)}`);
      if (pref.weather && !weather) lines.push("Погода недоступна или город не выбран.");
      const usd = fx?.quotes.find((x) => x.code === "KZT")?.perBase;
      if (usd) lines.push(`Курс: 1 USD ≈ ${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(usd)} ₸${fx?.date ? ` (${fx.date})` : ""}.`);
      if (news.length) lines.push("Казахстан: главное", ...news.slice(0, 3).map((item) => "• " + cleanLine(item.title)));
      lines.push("/digest off — отключить");
      await say(recipient.token, pref.chat_id, lines.join("\n"), [[{ text: "Открыть VVVion Space", url: "https://vvvion.space/" }]]);
      return true;
    }));
    await sql`delete from telegram_digest_claims where local_day < current_date - 30`;
    const failures = accepted.filter((x) => x.status === "rejected").length;
    if (failures) console.warn("[telegram-digest] unsuccessful jobs:", failures);
    return accepted.filter((x) => x.status === "fulfilled" && x.value).length;
  } finally {
    running = false;
  }
}
