/**
 * Live stations of the audio room. The sound goes from the station straight to the listener: the site only knows the address.
 * Every host here must also be in RADIO_HOSTS, or the page's own policy will refuse it.
 */
export type Station = { id: string; name: string; about: { ru: string; en: string; kk: string }; streams: readonly string[]; mark: string; tint: readonly [string, string] };

const record = (code: string) => [96, 64].map((rate) => `https://radiorecord.hostingradio.ru/${code}${rate}.aacp`);
const soma = (code: string) => [1, 2, 6].map((node) => `https://ice${node}.somafm.com/${code}-128-mp3`);

export const RADIO_HOSTS = ["https://*.hostingradio.ru", "https://*.somafm.com", "https://radio.plaza.one"] as const;

export const STATIONS: readonly Station[] = [
  { id: "record", name: "Radio Record", about: { ru: "Танцевальные хиты", en: "Dance hits", kk: "Би хиттері" }, streams: record("rr_main"), mark: "RR", tint: ["#ff5a5f", "#a3123a"] },
  { id: "phonk", name: "Phonk", about: { ru: "Фонк без пауз", en: "Non-stop phonk", kk: "Үздіксіз фонк" }, streams: record("phonk"), mark: "PH", tint: ["#8b5cf6", "#2e1065"] },
  { id: "groove-salad", name: "Groove Salad", about: { ru: "Спокойный фон для дел", en: "Calm beats to work to", kk: "Жұмысқа баяу ырғақ" }, streams: soma("groovesalad"), mark: "GS", tint: ["#6ee7b7", "#0f766e"] },
  { id: "chill", name: "Chill-Out", about: { ru: "Мягкая электроника", en: "Soft electronic", kk: "Жұмсақ электроника" }, streams: record("chil"), mark: "CH", tint: ["#7dd3fc", "#1d4ed8"] },
  { id: "rock", name: "Record Rock", about: { ru: "Рок и альтернатива", en: "Rock and alternative", kk: "Рок пен альтернатива" }, streams: record("rock"), mark: "RO", tint: ["#fb923c", "#7c2d12"] },
  { id: "gold", name: "Record Gold", about: { ru: "Хиты прошлых лет", en: "Hits of the past", kk: "Өткен жылдар хиттері" }, streams: record("gold"), mark: "GO", tint: ["#fcd34d", "#92400e"] },
  { id: "russian-hits", name: "Russian Hits", about: { ru: "Русские хиты", en: "Russian hits", kk: "Орыс хиттері" }, streams: record("russianhits"), mark: "RU", tint: ["#f472b6", "#831843"] },
  { id: "deep", name: "Deep", about: { ru: "Дип-хаус для вечера", en: "Deep house for the evening", kk: "Кешке арналған дип-хаус" }, streams: record("deep"), mark: "DE", tint: ["#818cf8", "#1e1b4b"] },
  { id: "plaza", name: "Nightwave Plaza", about: { ru: "Вейпорвейв и сити-поп", en: "Vaporwave and city pop", kk: "Вейпорвейв пен сити-поп" }, streams: ["https://radio.plaza.one/mp3"], mark: "NP", tint: ["#f0abfc", "#0e7490"] },
  { id: "drone-zone", name: "Drone Zone", about: { ru: "Эмбиент для сна", en: "Ambient for sleep", kk: "Ұйқыға арналған эмбиент" }, streams: soma("dronezone"), mark: "DZ", tint: ["#94a3b8", "#0f172a"] },
];

const byStream = new Map(STATIONS.map((station) => [station.streams[0], station]));
/** The station that this address belongs to, if it is a station at all. */
export const stationOf = (src: string) => byStream.get(src);
export const isLive = (src: string) => byStream.has(src);

/** A square card with the station's letters: for the player, the lock screen and the notification. No logos are copied. */
export function stationCover(station: Station): string {
  const [from, to] = station.tint;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/><g fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="10"><circle cx="396" cy="116" r="56"/><circle cx="396" cy="116" r="112"/><circle cx="396" cy="116" r="168"/></g><circle cx="396" cy="116" r="18" fill="#fff" fill-opacity=".9"/><text x="44" y="452" font-family="system-ui,sans-serif" font-weight="800" font-size="190" letter-spacing="-10" fill="#fff">${station.mark}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
