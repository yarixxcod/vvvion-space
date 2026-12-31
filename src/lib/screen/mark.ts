const SCREEN = /⟦screen:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})⟧/gi;
const BOOK = /⟦book:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})⟧/gi;
const POST = /⟦post:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})⟧/gi;
const MEGA = /⟦mega:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})⟧/gi;

const PAY = /⟦pay:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})⟧/gi;
const PERSON = /⟦person:([A-Za-z0-9_-]{1,128})⟧/g;
const GEO = /⟦geo:(-?\d{1,2}(?:\.\d{1,6})?,-?\d{1,3}(?:\.\d{1,6})?)⟧/g;

/** A transfer made in the chat: the sum is always read from the bank and never from the message. */
export const payMark = (id: string) => `⟦pay:${id}⟧`;
export const personMark = (id: string) => `⟦person:${id}⟧`;
export function geoMark(lat: number, lon: number): string | null {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? `⟦geo:${lat.toFixed(5)},${lon.toFixed(5)}⟧` : null;
}
export function geoPoint(value: string): { lat: number; lon: number } | null {
  const [lat, lon] = value.split(",").map(Number);
  return lat !== undefined && lon !== undefined && Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function screenMark(id: string): string {
  return `⟦screen:${id}⟧`;
}

export function bookMark(id: string): string {
  return `⟦book:${id}⟧`;
}

export function postMark(id: string): string {
  return `⟦post:${id}⟧`;
}

export function megaMark(id: string): string {
  return `⟦mega:${id}⟧`;
}

function take(body: string, pattern: RegExp): { text: string; ids: string[] } {
  const ids: string[] = [];
  const text = body.replace(pattern, (_full, id: string) => {
    ids.push(id);
    return "";
  });
  return { text, ids };
}

export function splitScreen(body: string): { text: string; ids: string[] } {
  const next = take(body, SCREEN);
  return { text: tidy(next.text), ids: next.ids };
}

export type ChatParts = { text: string; screen: string[]; books: string[]; posts: string[]; mega: string[]; pay: string[]; people: string[]; geo: string[] };
export const hasCards = (parts: ChatParts) => Object.values(parts).some((value) => Array.isArray(value) && value.length > 0);
export function splitChat(body: string): ChatParts {
  const screen = take(body, SCREEN);
  const books = take(screen.text, BOOK);
  const posts = take(books.text, POST);
  const mega = take(posts.text, MEGA);
  const pay = take(mega.text, PAY);
  const people = take(pay.text, PERSON);
  const geo = take(people.text, GEO);
  return { text: tidy(geo.text), screen: screen.ids, books: books.ids, posts: posts.ids, mega: mega.ids, pay: pay.ids, people: people.ids, geo: geo.ids };
}

function tidy(value: string): string {
  return value.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}


/** What a list of chats or a notification says about the cards of a message. */
export function cardWords(parts: ChatParts): string {
  return [parts.books.length && "Книга", parts.posts.length && "Запись", parts.mega.length && "Файл", parts.screen.length && "Видео", parts.pay.length && "Перевод вублей", parts.people.length && "Контакт", parts.geo.length && "Геопозиция"].filter(Boolean).join(", ");
}
