import { getSql } from "@/lib/db";
import { fetchFx } from "@/lib/fx/service";
import { cleanFx } from "@/lib/fx/parse";
import { fetchWttr } from "@/lib/weather/service";
import { localWear, type WeatherDay, type WeatherMore } from "@/lib/weather/parse";
import { listOccurrences } from "@/lib/calendar/sql.server";
import { shopCatalog } from "@/lib/pay/shop.server";
import { readWalletBalance } from "@/lib/pay/topup.server";
import { readVubliRate } from "@/lib/pay/vubli-float.server";
import { packagesBody } from "@/lib/pay/vubli-rate";
import { readMobileBankActivity } from "@/lib/social/bank";
import { readDisk } from "@/lib/social/disk";
import { DISK_ID } from "@/lib/social/disk-path";
import { mobileError } from "@/lib/mobile/http.server";

type Weather = { city: string; place: string; temp: number; feels: number; wind: number; humidity: number; precip: number; code: number; more?: WeatherMore; advice: string; days: WeatherDay[] };
const CITIES = 128;
const REFRESH = 600_000;
const STALE = 30 * 60_000;
const weatherCache = new Map<string, { at: number; data: Weather | null; pending?: Promise<Weather | null> }>();

/** The source is sometimes slow. The app is not kept waiting: it gets what is known, and the fresh sky a moment later. */
async function mobileWeather(city: string, patient = false): Promise<Weather | null> {
  const known = weatherCache.get(city.toLocaleLowerCase("ru"))?.data ?? null, fresh = skyOf(city);
  if (patient) return fresh;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Weather | null>((resolve) => { timer = setTimeout(() => resolve(known), 1_350); });
  return Promise.race([fresh, late]).finally(() => clearTimeout(timer));
}
async function skyOf(city: string): Promise<Weather | null> {
  const key = city.toLocaleLowerCase("ru");
  const cached = weatherCache.get(key);
  if (cached?.pending) return cached.pending;
  const now = Date.now();
  if (cached && now - cached.at < (cached.data ? REFRESH : 20_000)) return cached.data;
  if (!cached && weatherCache.size >= CITIES) {
    const oldest = [...weatherCache].find(([, row]) => !row.pending)?.[0];
    if (!oldest) return null;
    weatherCache.delete(oldest);
  }
  const pending = fetchWttr(city, { timeoutMs: 8_000, mobile: true }).then(card => ({
    city: card.city, place: card.place, temp: card.temp, feels: card.feels, wind: card.wind, humidity: card.humidity, precip: card.precip,
    code: card.code, more: card.more, advice: localWear(card), days: card.days.filter((day) => day.date),
  })).then(data => {
    weatherCache.set(key, { at: Date.now(), data });
    return data;
  }).catch(() => {
    if (cached?.data && now - cached.at < STALE) {
      weatherCache.set(key, cached);
      return cached.data;
    }
    weatherCache.set(key, { at: Date.now(), data: null });
    return null;
  });
  weatherCache.set(key, { at: now, data: cached?.data ?? null, pending });
  return pending;
}

function safeCity(raw: string | null) {
  if (raw == null) return "";
  const city = raw.normalize("NFC").trim().replace(/ +/g, " ");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .,'-]{1,59}$/u.test(city)) mobileError(400, "Недопустимое название города");
  return city;
}

async function savedCity(actorId: string): Promise<string> {
  const sql = await getSql();
  const rows = await sql<{ city: string }>`
    select city from weather_cities where user_id = ${actorId} order by added_at desc limit 1
  `;
  return rows[0]?.city ?? "";
}

async function serviceCalendar(actorId: string) {
  const from = Math.floor(Date.now() / 60_000) * 60_000;
  const to = from + 7 * 86_400_000;
  const result = await listOccurrences(actorId, new Date(from).toISOString(), new Date(to).toISOString());
  if (!result.events) return [];
  return result.events
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
    .slice(0, 40)
    .map(event => ({
      id: event.id, title: event.title, at: event.startsAt,
      durationMin: Math.max(0, Math.round((Date.parse(event.endsAt) - Date.parse(event.startsAt)) / 60_000)),
    }));
}

export async function loadMobileServices(actorId: string | null, request?: Request) {
  const params = request ? new URL(request.url).searchParams : null;
  // Two more questions live at this address: the outline of a city and the news.
  if (params?.has("map")) return (await import("@/lib/weather/city-map.server")).cityMap(safeCity(params.get("map")));
  if (params?.has("news")) {
    const [{ fetchNews }, { cleanCountries, cleanQuery, cleanTopic }] = await Promise.all([import("@/lib/news/service"), import("@/lib/news/parse")]);
    const countries = cleanCountries(params.get("news")), query = cleanQuery(params.get("q"));
    if (query && !actorId) return mobileError(401, "Поиск по новостям открыт со входом");
    if (!countries.length) return mobileError(400, "Выберите страну");
    return { news: await fetchNews(countries, cleanTopic(params.get("topic")), query).catch(() => mobileError(503, "Новости сейчас не отвечают")) };
  }
  const cityQuery = safeCity(params?.get("city") ?? null);
  const base = cleanFx(params?.get("base") ?? "RUB");
  if (!base) return mobileError(400, "Недопустимая базовая валюта");
  const city = cityQuery ? Promise.resolve(cityQuery) : actorId ? savedCity(actorId) : Promise.resolve("");
  const [weather, rates, calendar, cities] = await Promise.all([
    city.then(value => value ? mobileWeather(value) : null),
    fetchFx(base, 650).then(board => board.quotes.map(quote => ({ code: quote.code, value: quote.perBase, delta: null }))).catch(() => []),
    actorId ? serviceCalendar(actorId) : Promise.resolve([]),
    actorId ? savedCities(actorId) : Promise.resolve([] as string[]),
  ]);
  // The source is still answering: the app asks again in a moment.
  const late = !weather && Boolean(weatherCache.get((await city).toLocaleLowerCase("ru"))?.pending);
  if (!actorId && !weather && !late && !rates.length) return mobileError(503, "Источники сервисов временно недоступны");
  return { weather, rates, calendar, ratesBase: base, cities, ...(late ? { weatherLate: true } : {}) };
}
const CITY_LIMIT = 8;
async function savedCities(actorId: string): Promise<string[]> {
  const sql = await getSql();
  return (await sql<{ city: string }>`select city from weather_cities where user_id = ${actorId} order by added_at desc limit ${CITY_LIMIT}`).map((row) => row.city);
}
/** The cities a person follows are the same on the site and in the app. */
export async function mobileCities(actorId: string, body: Record<string, unknown>) {
  const city = safeCity(typeof body.city === "string" ? body.city : "");
  const sql = await getSql();
  if (body.action === "city-drop") { await sql`delete from weather_cities where user_id = ${actorId} and lower(city) = lower(${city})`; return { cities: await savedCities(actorId) }; }
  if (body.action !== "city-add") return mobileError(400, "Действие не найдено");
  const have = await savedCities(actorId);
  if (!have.some((item) => item.toLocaleLowerCase("ru") === city.toLocaleLowerCase("ru"))) {
    if (have.length >= CITY_LIMIT) mobileError(400, "Можно следить не больше чем за восемью городами");
    if (!(await mobileWeather(city, true))) mobileError(404, "Погода для этого города не нашлась");
    await sql`insert into weather_cities (user_id, city) values (${actorId}, ${city})`;
  }
  return { cities: await savedCities(actorId) };
}

export async function loadMobileShop(actorId: string | null) {
  const [catalog, balance] = await Promise.all([shopCatalog(), actorId ? readWalletBalance(actorId) : Promise.resolve(null)]);
  return { items: catalog.items, wallet: { balance } };
}

export async function loadMobileBank(actorId: string) {
  const [bank, rate] = await Promise.all([readMobileBankActivity(actorId), readVubliRate()]);
  const { baseVubPerRub, tiers } = packagesBody(rate.perRubX1000, rate.version);
  return {
    balance: bank.balance, rate: { baseVubPerRub, tiers },
    history: bank.history.map(({ id, direction, amount, createdAt, name, note }) => ({
      id, kind: direction, amount, at: new Date(createdAt).toISOString(), title: note || name,
    })),
    invite: bank.invite,
  };
}

export async function loadMobileDisk(actorId: string, path = "/") {
  const folderId = path === "/" ? null : path.startsWith("/") && DISK_ID.test(path.slice(1)) ? path.slice(1) : undefined;
  if (folderId === undefined) return mobileError(400, "Некорректный путь к папке");
  const disk = await readDisk(actorId, { folderId });
  if (folderId && !disk.folders.some(folder => folder.id === folderId)) return mobileError(404, "Папка не найдена");
  const files = disk.files.map(file => ({
    id: file.id, name: file.name, size: file.bytes, mime: file.mime,
    url: file.url, thumb: file.kind === "image" ? file.url : null,
    createdAt: new Date(file.createdAt).toISOString(),
  }));
  const folders = (folderId ? [] : disk.folders).slice(0, 200).map(({ id, name }) => ({
    id, name, size: 0, mime: "inode/directory",
    url: null, thumb: null, createdAt: null, path: `/${id}`,
  }));
  return { path, entries: [...folders, ...files], usage: { usedBytes: disk.used, limitBytes: disk.quota } };
}
