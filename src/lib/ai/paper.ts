export const PREF_PAPER = "yaronetic.paper";

export const PAPERS = [
  { id: "plain", label: { ru: "Ровный", en: "Plain", kk: "Біркелкі" }, hint: { ru: "Без рисунка", en: "No pattern", kk: "Өрнексіз" } },
  { id: "warm", label: { ru: "Тепло", en: "Warm", kk: "Жылы" }, hint: { ru: "Тёплый ровный фон", en: "A warm, solid background", kk: "Жылы, біркелкі фон" } },
  { id: "edge", label: { ru: "Кромка", en: "Edge", kk: "Жиек" }, hint: { ru: "Полоска сбоку, текст чистый", en: "A stripe along the edge", kk: "Шетінде жолақ" } },
  { id: "mesh", label: { ru: "Туман", en: "Mist", kk: "Тұман" }, hint: { ru: "Мягкие пятна", en: "Soft washes of colour", kk: "Жұмсақ түсті дақтар" } },
  { id: "cosmos", label: { ru: "Космос", en: "Cosmos", kk: "Ғарыш" }, hint: { ru: "Орбиты и звёзды", en: "Orbits and stars", kk: "Орбиталар мен жұлдыздар" } },
  { id: "aurora", label: { ru: "Аврора", en: "Aurora", kk: "Шұғыла" }, hint: { ru: "Северное сияние", en: "Northern lights", kk: "Солтүстік шұғыласы" } },
  { id: "ocean", label: { ru: "Океан", en: "Ocean", kk: "Мұхит" }, hint: { ru: "Глубокий синий", en: "Deep blue", kk: "Қою көк" } },
  { id: "dusk", label: { ru: "Закат", en: "Sunset", kk: "Күн батуы" }, hint: { ru: "Розовый и лиловый", en: "Pink and lilac", kk: "Қызғылт және жұпаргүл түстері" } },
  { id: "graphite", label: { ru: "Графит", en: "Graphite", kk: "Графит" }, hint: { ru: "Сдержанный минимализм", en: "Understated minimalism", kk: "Ұстамды минимализм" } },
] as const;

export type PaperId = (typeof PAPERS)[number]["id"];

export function readStoredPaper(value: string | null): PaperId {
  if (value === "dots") return "warm";
  if (value === "hatch") return "edge";
  if (PAPERS.some((paper) => paper.id === value)) return value as PaperId;
  return "plain";
}

export function isPaper(value: string | null): value is PaperId {
  return PAPERS.some((paper) => paper.id === value);
}

export function applyPaper(paper: PaperId) {
  if (typeof document === "undefined") return;
  if (paper === "plain") delete document.documentElement.dataset.paper;
  else document.documentElement.dataset.paper = paper;
}
