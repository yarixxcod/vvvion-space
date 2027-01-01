import type { ServiceView } from "./service-view.ts";

type Words = { ru: string; en: string; kk: string };
export type ServiceTile = { id: ServiceView; title: Words; text: Words; cover: string; fresh?: boolean; /** Words people look for it by. */ find: string };
const same = (word: string): Words => ({ ru: word, en: word, kk: word });

/**
 * Every service, in the order of the page. The site, the Android app and the search all read this one list: a service added here,
 * with its cover, is everywhere at once and needs no new version of the app.
 */
export const SERVICES: readonly ServiceTile[] = [
  { id: "voice", title: same("Voice Studio"), text: { ru: "Синтез голоса бесплатно", en: "Free voice synthesis", kk: "Тегін дауыс синтезі" }, cover: "/services/voice-studio.svg", find: "голос озвучка синтез речи tts диктор дауыс voice speech" },
  { id: "calendar", title: { ru: "Календарь", en: "Calendar", kk: "Күнтізбе" }, text: { ru: "Встречи и напоминания", en: "Events and reminders", kk: "Кездесу мен еске салу" }, cover: "/services/calendar-v2.webp", fresh: true, find: "напоминание встреча событие дата расписание reminder event" },
  { id: "alarm", title: { ru: "Будильник", en: "Alarm clock", kk: "Оятқыш" }, text: { ru: "Будильник, таймер и секундомер", en: "Alarm, timer and stopwatch", kk: "Оятқыш, таймер және секундомер" }, cover: "/services/alarm.svg", fresh: true, find: "будильник таймер секундомер разбудить alarm timer stopwatch оятқыш" },
  { id: "weather", title: { ru: "Погода", en: "Weather", kk: "Ауа райы" }, text: { ru: "Прогноз и советы", en: "Forecast & advice", kk: "Болжам мен кеңес" }, cover: "/services/weather-v2.webp", find: "прогноз дождь снег температура forecast" },
  { id: "news", title: { ru: "Новости", en: "News", kk: "Жаңалықтар" }, text: { ru: "Главное по странам", en: "Headlines by country", kk: "Елдер жаңалықтары" }, cover: "/services/news-v2.webp", find: "события сми headlines" },
  { id: "fx", title: { ru: "Курсы валют", en: "Exchange rates", kk: "Валюта бағамы" }, text: { ru: "Курсы и конвертер", en: "Rates & converter", kk: "Бағам мен айырбастау" }, cover: "/services/fx-v2.webp", find: "доллар евро тенге рубль биткоин крипта конвертер обмен dollar crypto" },
  { id: "bench", title: same("AI Bench"), text: { ru: "Сравнение ИИ-моделей", en: "Compare AI models", kk: "ЖИ үлгілерін салыстыру" }, cover: "/services/bench-v2.svg", fresh: true, find: "сравнение моделей бенчмарки тесты рейтинг benchmark compare" },
  { id: "vpn", title: same("Connect"), text: { ru: "Ваше подключение", en: "Your connection", kk: "Сіздің байланысыңыз" }, cover: "/services/vpn-v2.webp", find: "vpn впн подключение сервер" },
  { id: "grab", title: { ru: "Загрузчик", en: "Downloader", kk: "Жүктеуіш" }, text: same("YouTube, Instagram, VK"), cover: "/services/grab-v2.webp", find: "скачать видео ютуб инстаграм download youtube" },
  { id: "speed", title: { ru: "Скорость", en: "Speed test", kk: "Жылдамдық" }, text: { ru: "Интернет под контролем", en: "Check your internet", kk: "Интернетті тексеру" }, cover: "/services/speed-v2.webp", fresh: true, find: "спидтест интернет пинг ping speedtest" },
  { id: "api", title: same("API"), text: { ru: "Ключи и подключение к своим инструментам", en: "Keys for your own tools", kk: "Өз құралдарыңызға кілттер" }, cover: "/services/api-v3.webp", find: "ключ разработчик openai key developer" },
];

export const servicePath = (id: ServiceView) => `/?place=services&svc=${id}`;
/** What the API gives to the app: whole, in one language, with the addresses of the covers. */
export function servicesFor(lang: keyof Words, api: boolean) {
  return SERVICES.filter((row) => row.id !== "api" || api).map((row) => ({ id: row.id, title: row.title[lang], text: row.text[lang], cover: row.cover, fresh: row.fresh === true, path: servicePath(row.id) }));
}
