import { SITE } from "@/lib/release";
import { MIRROR_HOST, MIRROR_ORIGIN } from "./site-hosts.ts";

export type CircleTab = "chat" | "feed" | "play" | "services" | "disk" | "bank" | "shop" | "apps" | "admin";

const CIRCLE_TABS: readonly CircleTab[] = ["chat", "feed", "play", "services", "disk", "bank", "shop", "apps", "admin"];

export function isCircleTab(value: unknown): value is CircleTab {
  return typeof value === "string" && (CIRCLE_TABS as readonly string[]).includes(value);
}

export type Place = {
  slug: string;
  tab: CircleTab;
  name: string;
  title: string;
  description: string;
  lead: string;
};

export const PLACES: Place[] = [
  {
    slug: "messages",
    tab: "chat",
    name: "Сообщения",
    title: "Сообщения — круг vvvion.space",
    description: "Личные диалоги, группы, голосовые, стикеры и файлы до 200 МБ. Переписка круга vvvion.space.",
    lead: "Друзья, группы и файлы в одной переписке. Голосовые можно расшифровать, картинку открыть крупно. Файл в сообщении — до 200 МБ.",
  },
  {
    slug: "feed",
    tab: "feed",
    name: "Лента",
    title: "Лента — круг vvvion.space",
    description: "Записи и ответы круга vvvion.space: текст, картинки и обсуждение.",
    lead: "Короткие записи тех, с кем вы в круге. Ответ виден под записью, а не в отдельном чате.",
  },
  {
    slug: "play",
    tab: "play",
    name: "Досуг",
    title: "Книги, видео, музыка и игры — vvvion.space",
    description: "Книги, видео, музыка и игры внутри vvvion.space. За игры дают вубли: до 160 в сутки, плюс серия, задания и лига.",
    lead: "Читальня держит EPUB, FB2, TXT и PDF. Смотрельня и Слушальня открывают видео и музыку. В играх — забег дня, лига недели и награды за результат.",
  },
  {
    slug: "services",
    tab: "services",
    name: "Сервисы",
    title: "Погода, новости, курсы, Connect и календарь — vvvion.space",
    description: "Погода, новости, курсы, подписка VVVion Connect и личный календарь.",
    lead: "Погода, новости, курсы, Connect и календарь.",
  },
  {
    slug: "disk",
    tab: "disk",
    name: "Хранилище",
    title: "Хранилище — картинки и голосовые — vvvion.space",
    description: "Личный диск vvvion.space: картинки моделей, голосовые, общая ссылка и архив.",
    lead: "Сюда сами складываются рисунки и голос из чата. Место можно докупить, архив скачивается целиком.",
  },
  {
    slug: "bank",
    tab: "bank",
    name: "Кошелёк",
    title: "Кошелёк с вублями — vvvion.space",
    description: "Внутренние вубли vvvion.space: баланс, перевод другу или по номеру и приглашения. Это не деньги.",
    lead: "Вубли — внутренняя мелочь сервиса, не рубли и не электронные деньги. Баланс, перевод другу или по номеру.",
  },
  {
    slug: "shop",
    tab: "shop",
    name: "Магазин",
    title: "Магазин — vvvion.space",
    description: "Подписка VVVION PREMIUM, место на диске, дополнительные запросы и персонажи для чата.",
    lead: "Подписка на 30 дней, место на диске и персонажи. Вубли — внутренняя мелочь, не деньги.",
  },
  {
    slug: "apps",
    tab: "apps",
    name: "Приложения",
    title: "Приложения — vvvion.space",
    description: "Свежие приложения VVVion Space для Windows и Android.",
    lead: "Скачайте программу для Windows или Android. В браузере тот же аккаунт.",
  },
];

export function placeBySlug(slug: string): Place | undefined {
  return PLACES.find((place) => place.slug === slug);
}

export function placePath(slug: string): string {
  return `/c/${slug}`;
}

export function absoluteUrl(path: string): string {
  const onMirror = typeof window !== "undefined" && window.location.hostname === MIRROR_HOST;
  const origin = onMirror ? MIRROR_ORIGIN : SITE;
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}
