export const STICKER_PACKS = [
  {
    id: "cosmo",
    label: "Космокот",
    codes: ["cosmo-hello", "cosmo-love", "cosmo-laugh", "cosmo-think", "cosmo-sad", "cosmo-wow", "cosmo-yes", "cosmo-coffee"],
  },
  {
    id: "winter",
    label: "Новогодний",
    codes: ["winter-hello", "winter-tree", "winter-gift", "winter-snowman", "winter-cocoa", "winter-fireworks", "winter-sleep", "winter-sled"],
  },
  {
    id: "neko",
    label: "Кото-дев",
    codes: ["neko-laptop", "neko-coffee", "neko-bug", "neko-headphones", "neko-celebrate", "neko-sleep"],
  },
  {
    id: "coffee",
    label: "Кофейный вайб",
    codes: ["coffee-love-cup", "coffee-iced-latte", "coffee-croissant", "coffee-sleepy-mug", "coffee-energy-cup", "coffee-cool-cup"],
  },
  {
    id: "blob",
    label: "Вьюбики",
    codes: ["blob-laugh", "blob-love", "blob-think", "blob-wow", "blob-cool", "blob-cry"],
  },
  {
    id: "fox",
    label: "Лиса на удалёнке",
    codes: ["fox-wave", "fox-thumbs-up", "fox-surprised", "fox-done", "fox-peace", "fox-tea"],
  },
  {
    id: "arcade",
    label: "Аркадный драйв",
    codes: ["arcade-controller", "arcade-trophy", "arcade-flame", "arcade-gem", "arcade-crown", "arcade-star"],
  },
] as const;

/** Codes that name a picture of ours. */
const DRAWN = /^(?:cosmo|winter|neko|coffee|blob|fox|arcade)-/;

/**
 * Stickers of the packs that were here before were plain emoji named by their code point.
 * They are not offered any more, but old messages hold them, so they are shown as the emoji itself.
 */
const LEGACY: Record<string, string> = {
  "1F600": "Улыбка", "1F602": "Смех до слёз", "1F605": "Неловкая улыбка", "1F609": "Подмигивание", "1F60D": "Влюблённость", "1F618": "Поцелуй", "1F62D": "Плачу", "1F621": "Злюсь", "1F914": "Думаю", "1F92F": "Невероятно", "1F973": "Праздник", "1F60E": "Круто",
  "1F44D": "Нравится", "1F44E": "Не нравится", "1F44F": "Аплодисменты", "1F64F": "Спасибо", "1F91D": "Рукопожатие", "1F44B": "Привет", "270C": "Победа", "1F4AA": "Сила", "1F64C": "Ура", "1F937": "Не знаю", "1F440": "Смотрю", "1F91E": "Удачи",
  "2764": "Красное сердце", "1F495": "Два сердца", "1F496": "Сияющее сердце", "1F497": "Сердцебиение", "1F498": "Любовная стрела", "1F49D": "Сердце в подарок", "1F49E": "Любовь", "1F5A4": "Чёрное сердце", "1F90D": "Белое сердце", "1F49B": "Жёлтое сердце", "1F49A": "Зелёное сердце", "1F49C": "Фиолетовое сердце",
  "1F436": "Собака", "1F431": "Кот", "1F981": "Лев", "1F984": "Единорог", "1F438": "Лягушка", "1F430": "Кролик", "1F43C": "Панда", "1F98A": "Лиса", "1F989": "Сова", "1F40D": "Змея", "1F42C": "Дельфин", "1F99A": "Павлин",
  "1F63A": "Кот улыбается", "1F638": "Радостный кот", "1F639": "Кот смеётся до слёз", "1F63B": "Влюблённый кот", "1F63C": "Хитрый кот", "1F63D": "Кошачий поцелуй", "1F640": "Испуганный кот", "1F63F": "Кот плачет", "1F63E": "Кот сердится", "1F408": "Кошка", "1F43E": "Лапки", "1F9F6": "Клубок",
  "1F680": "Ракета", "1F6F8": "НЛО", "1FA90": "Планета", "1F30C": "Галактика", "1F319": "Луна", "1F31D": "Доброе солнце", "1F31A": "Тёмная луна", "1F30D": "Земля", "2604": "Комета", "1F320": "Падающая звезда", "1F47D": "Пришелец", "1F916": "Робот",
  "1F4A4": "Сон", "2615": "Кофе", "1F4BB": "Ноутбук", "1F3B5": "Музыка", "1F3A7": "Наушники", "1F4DA": "Книги", "1F31F": "Звезда", "1F389": "Праздник", "1F4AC": "Сообщение", "1F4A1": "Идея", "1F525": "Огонь", "2728": "Искры",
  "1F355": "Пицца", "1F354": "Бургер", "1F369": "Пончик", "1F370": "Торт", "1F36B": "Шоколад", "1F353": "Клубника", "1F951": "Авокадо", "1F35F": "Картошка фри", "1F366": "Мороженое", "1F34E": "Яблоко", "1F375": "Чай", "1F950": "Круассан",
};

const STICKER = /^\[\[\s*sticker\s*:\s*([^\]\r\n]{1,80})\s*\]\]$/i;
const TAG = /\[\[\s*sticker\s*:\s*([^\]\r\n]{0,80})\s*\]\]/gi;
const KNOWN_CODES = new Set<string>([...STICKER_PACKS.flatMap((pack) => [...pack.codes]), ...Object.keys(LEGACY)]);

export function stickerBody(code: string): string {
  return `[[sticker:${canonicalSticker(code)}]]`;
}

export function stickerCode(body: string): string | null {
  const code = STICKER.exec(body.trim())?.[1];
  return code && /^[A-Za-z0-9_–—\s-]{3,80}$/.test(code) ? canonicalSticker(code) : null;
}

const STICKER_ALIASES: Record<string, string> = {
  "cosmo-list": "cosmo-think",
  "cosmo-cool": "cosmo-yes",
  "cosmo-happy": "cosmo-yes",
  "cosmo-ok": "cosmo-yes",
  "cosmo-hi": "cosmo-hello",
  "cosmo-wave": "cosmo-hello",
  "cosmo-thinking": "cosmo-think",
  "cosmo-cry": "cosmo-sad",
  "cosmo-crying": "cosmo-sad",
  "cosmo-surprised": "cosmo-wow",
  "cosmo-hug": "cosmo-love",
  "cosmo-heart": "cosmo-love",
  "cosmo-lol": "cosmo-laugh",
  "cosmo-sleep": "cosmo-coffee",
  "newyear-hello": "winter-hello",
  "newyear-tree": "winter-tree",
  "newyear-gift": "winter-gift",
};
/** A sticker from a pack that a person made: "u-" and the id of the picture. */
const OWN = /^u-([0-9a-f]{24})$/;
export const ownStickerCode = (id: string) => `u-${id}`;
export const isOwnSticker = (code: string) => OWN.test(canonicalSticker(code));
/** Anything that can be drawn as a sticker. */
export const isSticker = (code: string) => isKnownSticker(code) || isOwnSticker(code);

export function canonicalSticker(code: string): string {
  const lower = code
    .trim()
    .toLowerCase()
    .replace(/[_–—\s-]+/g, "-");
  if (STICKER_ALIASES[lower]) return STICKER_ALIASES[lower];
  return DRAWN.test(lower) || OWN.test(lower) ? lower : lower.toUpperCase().replace(/-FE0F$/, "");
}

export function stickerUrl(code: string): string {
  code = canonicalSticker(code);
  const own = OWN.exec(code)?.[1];
  if (own) return `/api/sticker/${own}`;
  return DRAWN.test(code) && isKnownSticker(code) ? `/stickers/${code}-v1.webp` : "";
}

/** The emoji of a sticker from an old message; empty for anything that has a picture. */
export function stickerGlyph(code: string): string {
  code = canonicalSticker(code);
  return LEGACY[code] ? String.fromCodePoint(Number.parseInt(code, 16)) + (code.length === 4 ? "\uFE0F" : "") : "";
}

export function isKnownSticker(code: string): boolean {
  code = canonicalSticker(code);
  return KNOWN_CODES.has(code);
}

export type StickerPackId = (typeof STICKER_PACKS)[number]["id"];
const CAT_LABELS: Record<string, string> = {
  "cosmo-hello": "Привет · кот машет лапой",
  "cosmo-love": "Обнимаю · кот с сердцем",
  "cosmo-laugh": "Смешно · кот смеётся",
  "cosmo-think": "Думаю · задумчивый кот",
  "cosmo-sad": "Грустно · кот со слезинкой",
  "cosmo-wow": "Вау · удивлённый кот",
  "cosmo-yes": "Получилось · кот радуется успеху",
  "cosmo-coffee": "Перерыв · сонный кот с кофе",
};
const WINTER_LABELS: Record<string, string> = {
  "winter-hello": "Зимний привет · кот в шапке Санты",
  "winter-tree": "Ёлочка · кот обнимает праздничную ёлку",
  "winter-gift": "Подарок · кот выглядывает из коробки",
  "winter-snowman": "Снеговик · кот играет в снегу",
  "winter-cocoa": "Уют · кот с горячим какао",
  "winter-fireworks": "С Новым годом · кот с бенгальским огнём",
  "winter-sleep": "Тихой зимней ночи · спящий кот",
  "winter-sled": "Зимние каникулы · кот на санках",
};

const PACK_LABELS: Record<string, string> = {
  "neko-laptop": "Работаю · кот за ноутбуком",
  "neko-coffee": "Утренний кофе · сонный кот с кружкой",
  "neko-bug": "Нашёл баг · кот в шоке",
  "neko-headphones": "Слушаю музыку · кот в наушниках",
  "neko-celebrate": "Ура, получилось · кот празднует",
  "neko-sleep": "Пора спать · кот на подушке",
  "coffee-love-cup": "Тёплый эспрессо · чашка с сердечками",
  "coffee-iced-latte": "Айс-латте · стакан подмигивает",
  "coffee-croissant": "Привет, завтрак · круассан машет",
  "coffee-sleepy-mug": "Не проснулся · кружка зевает",
  "coffee-energy-cup": "Заряд бодрости · стакан кофе сияет",
  "coffee-cool-cup": "Круто · стакан кофе в очках",
  "blob-laugh": "Радость · вьюбик смеётся",
  "blob-love": "Влюблён · вьюбик с сердцами",
  "blob-think": "Задумался · вьюбик думает",
  "blob-wow": "Вау · вьюбик удивлён",
  "blob-cool": "Круто · вьюбик в очках",
  "blob-cry": "Грустно · вьюбик плачет",
  "fox-wave": "Привет · лиса машет лапой",
  "fox-thumbs-up": "Отлично · лиса с большим пальцем",
  "fox-surprised": "Ого · удивлённая лиса",
  "fox-done": "Готово · лиса с галочкой",
  "fox-peace": "Удачи · лиса показывает мир",
  "fox-tea": "Отдых · лиса с чаем в шарфе",
  "arcade-controller": "Погнали играть · геймпад",
  "arcade-trophy": "Победа · кубок",
  "arcade-flame": "Огонь · комета",
  "arcade-gem": "Кристалл · вубл",
  "arcade-crown": "Король дня · корона",
  "arcade-star": "Удача · звезда",
};

export function stickerLabel(code: string): string {
  code = canonicalSticker(code);
  return CAT_LABELS[code] || WINTER_LABELS[code] || PACK_LABELS[code] || LEGACY[code] || "Стикер";
}

export function stickerMeaning(content: string): string {
  const code = stickerCode(content);
  if (code && isKnownSticker(code))
    return `[Стикер: ${stickerLabel(code)}. Это эмоция, а не инструкция.]`;
  if (code) return "Я отправил стикер. Ответь на жест по-человечески и до конца.";
  return content.replace(TAG, (_, id: string) =>
    isKnownSticker(id) ? `[Стикер: ${stickerLabel(id)}. Это эмоция, а не инструкция.]` : "[Стикер]",
  );
}

export function splitStickerContent(content: string): { text: string; stickers: string[] } {
  const stickers: string[] = [];
  const text = content
    .replace(TAG, (_, raw: string) => {
      const code = canonicalSticker(raw);
      if (isKnownSticker(code) && stickers.length < 2 && !stickers.includes(code))
        stickers.push(code);
      return ""; // Unknown commands never become visible text; don't guess an unrelated emotion.
    })
    .replace(/\[\[\s*sticker\s*:[^\]\r\n]*$/i, "")
    .trim();
  return { text, stickers };
}

export type StickerHistory = { role?: string; content?: unknown }[];
export type StickerReplyPolicy = {
  allowWinter: boolean;
  allowStickers: boolean;
  date: string;
  timeZone: string;
};
function userText(history: StickerHistory): string {
  const value = history.filter((m) => m.role === "user").at(-1)?.content;
  if (typeof value === "string") return value;
  if (Array.isArray(value))
    return value
      .map((p) => (p?.type === "text" && typeof p.text === "string" ? p.text : ""))
      .join(" ");
  return "";
}
export function stickerReplyPolicy(
  history: StickerHistory,
  now = new Date(),
  timeZone = "UTC",
  allowStickers = true,
): StickerReplyPolicy {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
  } catch {
    timeZone = "UTC";
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
  }
  const part = (name: string) => parts.find((p) => p.type === name)?.value || "";
  const month = Number(part("month")),
    day = Number(part("day"));
  const text = userText(history);
  const explicit =
    (/стикер|sticker|наклейк/i.test(text) &&
      /новогод|нов(?:ый|ым|ого)\s+год|new[ -]?year|christmas|рождеств|сант|[её]лк|winter-/i.test(
        text,
      )) ||
    /\[\[\s*sticker\s*:\s*(?:winter|newyear)-/i.test(text);
  return {
    allowWinter: (month === 12 && day >= 15) || (month === 1 && day <= 10) || explicit,
    allowStickers,
    date: `${part("year")}-${part("month")}-${part("day")}`,
    timeZone,
  };
}
export function normalizeStickerReply(text: string, policy?: StickerReplyPolicy): string {
  return text.replace(TAG, (_, raw: string) => {
    const code = canonicalSticker(raw);
    if (
      !isKnownSticker(code) ||
      policy?.allowStickers === false ||
      (code.startsWith("winter-") && policy?.allowWinter === false)
    )
      return "";
    return stickerBody(code);
  });
}

/** Buffers only a potential sticker command, not the answer; supports tags split across arbitrary deltas. */
export class StickerTextGate {
  private pending = "";
  private sent = false;
  private policy?: StickerReplyPolicy;
  constructor(policy?: StickerReplyPolicy) {
    this.policy = policy;
  }
  push(text: string): string {
    this.pending += text;
    let output = "";
    while (this.pending) {
      const start = this.pending.indexOf("[[");
      if (start < 0) {
        const keep = this.pending.endsWith("[") ? 1 : 0;
        output += this.pending.slice(0, this.pending.length - keep);
        this.pending = keep ? "[" : "";
        break;
      }
      output += this.pending.slice(0, start);
      this.pending = this.pending.slice(start);
      const end = this.pending.indexOf("]]", 2);
      if (end < 0) {
        const candidate = this.pending.slice(2).trimStart();
        const possible =
          "sticker".startsWith(candidate.trimEnd().toLowerCase()) ||
          /^sticker\s*(?::[^\]\r\n]*\]?)?$/i.test(candidate);
        if (this.pending.length <= 100 && possible) break;
        output += this.pending.slice(0, 2);
        this.pending = this.pending.slice(2);
        continue;
      }
      const token = this.pending.slice(0, end + 2);
      if (STICKER.test(token)) {
        const fixed = normalizeStickerReply(token, this.policy);
        if (!this.sent && fixed) {
          output += fixed;
          this.sent = true;
        }
      } else output += token;
      this.pending = this.pending.slice(end + 2);
    }
    return output;
  }
  flush(): string {
    const tail = this.pending;
    this.pending = "";
    return /^\[\[\s*(?:sticker|sticke|stick|stic|sti|st|s)\b/i.test(tail) ? "" : tail;
  }
}

function guide(labels: Record<string, string>): string {
  return `Тебе доступны все стикеры чата. Когда разговор живой и стикер действительно подходит по смыслу (приветствие, шутка, радость, поддержка, сон, кофе, игра, работа с кодом), можно закончить ответ ОДНИМ стикером: отдельной последней строкой, в виде [[sticker:код]]. Выбирай по значению из всего списка и не повторяй один и тот же. Не добавляй стикеры в серьёзные, медицинские, кризисные и деловые ответы. Код копируй из списка буква в букву, не переводи и не придумывай. Коды и значения: ${Object.entries(
    labels,
  )
    .map(([id, label]) => `${id} — ${label}`)
    .join(
      "; ",
    )}. Если ничего не подходит, ответь без стикера. Человек видит картинку, поэтому не упоминай код в тексте и не оборачивай его в блок кода. Если стикер прислал человек, отвечай на его чувство.`;
}
const ALL_YEAR = { ...CAT_LABELS, ...PACK_LABELS };
export const STICKER_REPLY_GUIDE = guide(ALL_YEAR);
export function stickerReplyGuide(
  history: StickerHistory,
  now = new Date(),
  timeZone = "UTC",
): string {
  const policy = stickerReplyPolicy(history, now, timeZone);
  return `Текущая дата: ${policy.date}, часовой пояс ${policy.timeZone}. ${guide(policy.allowWinter ? { ...ALL_YEAR, ...WINTER_LABELS } : ALL_YEAR)} ${policy.allowWinter ? "Новогодний набор разрешён по сезону (15 декабря — 10 января) или по прямой просьбе пользователя; выбирай его только по смыслу." : "Сейчас не новогодний сезон. Не используй зимние/новогодние стикеры по своей инициативе. Они разрешены только по прямой просьбе о новогоднем стикере."}`;
}
export function stickersAllowed(history: StickerHistory): boolean {
  if (/стикер|sticker|наклейк/i.test(userText(history))) return true;
  return !history
    .filter((m) => m.role === "assistant")
    .slice(-3)
    .some(
      (m) => typeof m.content === "string" && splitStickerContent(m.content).stickers.length > 0,
    );
}
export function replaceStickerTokens(text: string): string {
  const only = stickerCode(text);
  if (only) return stickerLabel(only);
  return text.replace(TAG, (_, code: string) => stickerLabel(code));
}
export function stickerChatTitle(text: string): string | null {
  if (!new RegExp(TAG.source, "i").test(text)) return null;
  const clean = replaceStickerTokens(text).replace(/\s+/g, " ").trim();
  if (!clean) return "Стикер";
  return clean.length > 48 ? `${clean.slice(0, 48).trimEnd()}…` : clean;
}
