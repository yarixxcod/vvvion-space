import { SERVICES, servicePath } from "./services-list.ts";

/** The part of the search that needs no server: how words are compared and which places VVVion has. */
export type SearchLang = "ru" | "en" | "kk";
type Words = { ru: string; en: string; kk: string };
/** [icon] is a name both the site and the app know. [path] may be "act:…": something that opens over any page. */
export type SearchPlace = { id: string; title: Words; text?: Words; icon: string; path: string; find: string; guest?: boolean; cover?: string };

export const plain = (value: string) => value.toLocaleLowerCase("ru").replace(/ё/g, "е").replace(/\s+/g, " ").trim();
export const wordsOf = (query: string) => [...new Set(plain(query).split(/[\s,;]+/).filter(Boolean))].slice(0, 6);

const LATIN = "`qwertyuiop[]asdfghjkl;'zxcvbnm,.", CYRILLIC = "ёйцукенгшщзхъфывапролджэячсмитьбю";
/** "ghbdtn" typed with the wrong keyboard is "привет", and the other way round. Empty: nothing to turn over. */
export function otherKeys(query: string): string {
  const text = query.toLocaleLowerCase("ru");
  const latin = /[a-z]/.test(text), cyrillic = /[а-яё]/.test(text);
  if (latin === cyrillic) return "";
  const [from, to] = latin ? [LATIN, CYRILLIC] : [CYRILLIC, LATIN];
  const next = [...text].map((sign) => { const at = from.indexOf(sign); return at < 0 ? sign : to[at]!; }).join("");
  return next === text ? "" : next;
}

/** 0: not found. The beginning of the name is worth more than its middle, the name more than the words around it. */
export function rank(words: readonly string[], title: string, more = ""): number {
  if (!words.length) return 0;
  const name = plain(title), rest = plain(more);
  let sum = 0;
  for (const word of words) {
    const at = name.indexOf(word);
    if (at === 0) sum += 6;
    else if (at > 0) sum += /[\s"«(/._-]/.test(name[at - 1]!) ? 4 : 2;
    else if (rest.includes(word)) sum += 1;
    else return 0;
  }
  return sum + (name === words.join(" ") ? 6 : 0);
}

/** A piece of a long text around the first of the words. */
export function around(text: string, words: readonly string[], size = 120): string {
  const clean = text.replace(/\s+/g, " ").trim(), low = clean.toLocaleLowerCase("ru").replace(/ё/g, "е");
  const at = Math.min(...words.map((word) => low.indexOf(word)).filter((n) => n >= 0), clean.length);
  const from = at === clean.length ? 0 : Math.max(0, at - 34);
  return `${from ? "…" : ""}${clean.slice(from, from + size).trim()}${from + size < clean.length ? "…" : ""}`;
}

const place = (id: string, icon: string, path: string, title: Words, find: string, more: Partial<SearchPlace> = {}): SearchPlace => ({ id, icon, path, title, find, ...more });
export const SEARCH_PLACES: readonly SearchPlace[] = [
  place("ai", "ai", "/", { ru: "ИИ-чат", en: "AI chat", kk: "ЖИ чаты" }, "чат нейросеть модель gpt вопрос ai", { guest: true }),
  place("chat", "chat", "/?place=chat", { ru: "Сообщения", en: "Messages", kk: "Хабарламалар" }, "чаты друзья переписка диалоги звонок группа"),
  place("feed", "feed", "/?place=feed", { ru: "Лента", en: "Feed", kk: "Таспа" }, "посты записи публикации истории"),
  place("projects", "projects", "/projects", { ru: "Проекты", en: "Projects", kk: "Жобалар" }, "артефакты страницы сайты документы forge"),
  place("forge", "forge", "/forge", { ru: "Forge", en: "Forge", kk: "Forge" }, "форж код сайт приложение разработка программирование"),
  place("studio", "studio", "/studio", { ru: "Video Studio", en: "Video Studio", kk: "Video Studio" }, "studio видео генерация ролик студия раскадровка"),
  place("disk", "disk", "/disk", { ru: "Хранилище", en: "Storage", kk: "Қойма" }, "диск мегадиск файлы облако фото"),
  place("play", "play", "/?place=play", { ru: "Досуг", en: "Leisure", kk: "Демалыс" }, "развлечения"),
  place("read", "book", "/?place=play&view=read", { ru: "Читальня", en: "Reading room", kk: "Оқу залы" }, "книги читать epub fb2"),
  place("watch", "film", "/?place=play&view=watch", { ru: "Смотрельня", en: "Watching room", kk: "Көрермен залы" }, "фильмы видео кино"),
  place("listen", "music", "/?place=play&view=listen", { ru: "Слушальня", en: "Listening room", kk: "Тыңдау залы" }, "музыка радио песни плейлисты плеер"),
  place("games", "game", "/?place=play&view=play", { ru: "Игры", en: "Games", kk: "Ойындар" }, "мини-игры карьера fusion catering тапалка вова змейка сапер 2048 звездный сад блоки пятнашки турнир"),
  place("services", "services", "/?place=services", { ru: "Сервисы", en: "Services", kk: "Қызметтер" }, "инструменты полезное"),
  place("bank", "bank", "/?place=bank", { ru: "Кошелёк", en: "Wallet", kk: "Әмиян" }, "вубли банк перевод баланс кредит пополнить"),
  place("shop", "shop", "/?place=shop", { ru: "Магазин", en: "Shop", kk: "Дүкен" }, "купить premium премиум персонажи место подписка"),
  place("apps", "apps", "/?place=apps", { ru: "Приложения", en: "Apps", kk: "Қолданбалар" }, "скачать android windows linux apk обновление", { guest: true }),
  place("settings", "settings", "act:settings", { ru: "Настройки", en: "Settings", kk: "Баптаулар" }, "тема язык звуки уведомления выход пароль оформление"),
  place("support", "support", "act:support", { ru: "Поддержка", en: "Support", kk: "Қолдау" }, "помощь вопрос ошибка жалоба"),
  place("updates", "updates", "/updates", { ru: "Что нового", en: "What is new", kk: "Не жаңалық" }, "обновления версия изменения", { guest: true }),
  place("legal", "legal", "/legal", { ru: "Правила и документы", en: "Terms and documents", kk: "Ережелер мен құжаттар" }, "соглашение политика конфиденциальность оферта", { guest: true }),
  ...SERVICES.filter((row) => row.id !== "api").map((row) => place(`svc-${row.id}`, "service", servicePath(row.id), row.title, row.find, { text: row.text, cover: row.cover })),
];

export type PlaceHit = { id: string; title: string; text: string; icon: string; path: string; cover: string };
/** Without words: the places to start from. */
export function findPlaces(query: string, lang: SearchLang, signed: boolean, size = 6): PlaceHit[] {
  const words = wordsOf(query);
  const show = (row: SearchPlace): PlaceHit => ({ id: row.id, title: row.title[lang], text: row.text?.[lang] ?? "", icon: row.icon, path: row.path, cover: row.cover ?? "" });
  const open = SEARCH_PLACES.filter((row) => signed || row.guest);
  if (!words.length) return open.filter((row) => !row.id.startsWith("svc-") && !["ai", "play", "legal", "updates"].includes(row.id)).map(show);
  return open.map((row) => ({ row, at: rank(words, row.title[lang], `${row.title.ru} ${row.title.en} ${row.title.kk} ${row.find} ${row.text?.[lang] ?? ""}`) })).filter((item) => item.at > 0).sort((a, b) => b.at - a.at).slice(0, size).map(({ row }) => show(row));
}

export const SEARCH_KINDS = ["people", "chats", "ai", "projects", "files", "music", "posts", "books"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
/** One thing that was found. [path] is an address of the site; a song has [song] instead, a musician [artist]. */
export type SearchItem = {
  id: string; title: string; note: string; path: string; image?: string; icon?: string;
  song?: { src: string; file: string; title: string; artist: string }; artist?: string; person?: { id: string; name: string; image: string | null; handle: string | null };
  file?: { place: "disk" | "mega"; id: string; mime: string; size: number; folder: boolean };
};
/** How many of a kind the general list shows; one kind alone shows more. */
export const SEARCH_FEW = 4, SEARCH_MANY = 40;
export type SearchAnswer = { query: string; /** The words were typed with the other keyboard: this is what was looked for. */ turned: string; groups: { kind: SearchKind; items: SearchItem[] }[] };
