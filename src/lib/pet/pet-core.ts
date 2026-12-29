/** The rules of the pet: pure, the same for the server, the site and the tests. */
export type FoodId = "apple" | "strawberry" | "banana" | "watermelon" | "cookie" | "milk" | "cheese" | "donut" | "cupcake" | "ice-cream" | "pizza" | "burger" | "sushi";
type Words = { ru: string; en: string; kk: string };
export type Food = { id: FoodId; title: Words; price: number; /** How many points of joy one piece gives. */ joy: number };

/** Prices are the starting ones; the live ones are in shop_prices and are changed in the admin panel. */
export const FOODS: readonly Food[] = [
  { id: "apple", title: { ru: "Яблоко", en: "Apple", kk: "Алма" }, price: 5, joy: 8 },
  { id: "strawberry", title: { ru: "Клубника", en: "Strawberry", kk: "Құлпынай" }, price: 6, joy: 9 },
  { id: "banana", title: { ru: "Банан", en: "Banana", kk: "Банан" }, price: 7, joy: 10 },
  { id: "cookie", title: { ru: "Печенье", en: "Cookie", kk: "Печенье" }, price: 8, joy: 11 },
  { id: "milk", title: { ru: "Молоко", en: "Milk", kk: "Сүт" }, price: 8, joy: 11 },
  { id: "cheese", title: { ru: "Сыр", en: "Cheese", kk: "Ірімшік" }, price: 10, joy: 13 },
  { id: "watermelon", title: { ru: "Арбуз", en: "Watermelon", kk: "Қарбыз" }, price: 10, joy: 13 },
  { id: "donut", title: { ru: "Пончик", en: "Donut", kk: "Донат" }, price: 12, joy: 16 },
  { id: "cupcake", title: { ru: "Капкейк", en: "Cupcake", kk: "Капкейк" }, price: 14, joy: 18 },
  { id: "ice-cream", title: { ru: "Мороженое", en: "Ice cream", kk: "Балмұздақ" }, price: 15, joy: 19 },
  { id: "pizza", title: { ru: "Пицца", en: "Pizza", kk: "Пицца" }, price: 20, joy: 25 },
  { id: "burger", title: { ru: "Бургер", en: "Burger", kk: "Бургер" }, price: 22, joy: 27 },
  { id: "sushi", title: { ru: "Суши с лососем", en: "Salmon sushi", kk: "Лосось сушиі" }, price: 28, joy: 34 },
];
export const foodOf = (id: unknown) => FOODS.find((food) => food.id === id) ?? null;

/** What each of the six likes most: such a piece gives half as much again. */
export const FAVORITES: Readonly<Record<string, FoodId>> = { pebble: "cookie", moon: "cheese", spark: "sushi", visor: "donut", bloom: "strawberry", pixel: "pizza" };

export const MOST_AT_ONCE = 100;
export const MOST_IN_STOCK = 500;
/** From full joy to the mark of a good day the pet goes for thirteen hours, to zero for almost three days. */
export const FALL_PER_HOUR = 1.5;
export const GOOD_JOY = 80;
/** Above this the pet is full and does not eat, so food is never wasted. */
export const FULL_JOY = 97;
export const STROKES = 5;
export const STROKE_JOY = 2;
export const START_JOY = 55;
export const PATH_DAYS = 30;
export const PREMIUM_REWARD_DAYS = 14;
/** The month of Premium for care is given once in so many days; the other rounds end with vubles. */
export const PREMIUM_REST_DAYS = 90;

export type Mark = { day: number; vubli: number; premiumDays: number; badge: "pet-week" | "pet-month" | null };
export const MARKS: readonly Mark[] = [
  { day: 3, vubli: 20, premiumDays: 0, badge: null },
  { day: 7, vubli: 50, premiumDays: 0, badge: "pet-week" },
  { day: 14, vubli: 100, premiumDays: 0, badge: null },
  { day: 21, vubli: 150, premiumDays: 0, badge: null },
  { day: 30, vubli: 300, premiumDays: PREMIUM_REWARD_DAYS, badge: "pet-month" },
];

/** More pieces at once cost less each. */
export const discountOf = (count: number) => (count >= 100 ? 15 : count >= 50 ? 10 : count >= 10 ? 5 : 0);
export function foodCost(price: number, count: number): number {
  if (!Number.isInteger(count) || count < 1 || count > MOST_AT_ONCE) throw new Error(`За один раз можно купить от 1 до ${MOST_AT_ONCE} штук`);
  return Math.max(1, Math.ceil((price * count * (100 - discountOf(count))) / 100));
}

const HOUR = 3_600_000, DAY = 86_400_000;
export function joyNow(joy: number, at: number, now: number): number {
  const left = joy - (Math.max(0, now - at) / HOUR) * FALL_PER_HOUR;
  return Math.round(Math.max(0, Math.min(100, left)) * 10) / 10;
}
/** A day of care goes by Moscow, so it never ends in the middle of an evening for the most of the people. */
export const careDay = (now: number) => new Date(now + 3 * HOUR).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** The same piece twice in a row is boring, the favourite one is a feast. */
export function joyOf(food: Food, face: string, last: string | null): number {
  const base = food.joy * (FAVORITES[face] === food.id ? 1.5 : 1);
  return Math.round(last === food.id ? base * 0.6 : base);
}

/** One free piece a day, not the most expensive one. The same for the whole day, different for different people. */
export function treatOf(userId: string, day: string): FoodId {
  let sum = 7;
  for (const char of `${userId}:${day}`) sum = (sum * 31 + char.charCodeAt(0)) >>> 0;
  const plain = FOODS.filter((food) => food.price <= 12);
  return plain[sum % plain.length]!.id;
}

export type Streak = { streak: number; best: number; rests: number; run: number; day: string | null };
/** The place on the way of thirty days, 0 before the first good day. */
export const placeOf = (streak: number) => (streak < 1 ? 0 : ((streak - 1) % PATH_DAYS) + 1);
/** Another good day. A missed day is covered by a day of rest, if there is one; without it the way begins again. */
export function goodDay(old: Streak, today: string): Streak {
  if (old.day === today) return old;
  const missed = old.day ? daysBetween(old.day, today) - 1 : 0;
  const kept = old.streak > 0 && missed >= 0 && missed <= old.rests;
  const streak = kept ? old.streak + 1 : 1;
  const rests = Math.min(2, (kept ? old.rests - Math.max(0, missed) : 1) + (kept && streak % 7 === 0 ? 1 : 0));
  return { streak, best: Math.max(old.best, streak), rests, run: placeOf(streak) === 1 ? old.run + 1 : old.run, day: today };
}
/** The streak as it is worth now: a broken one is shown as broken before the next feeding. */
export function streakNow(old: Streak, today: string): number {
  if (!old.day || old.streak < 1) return 0;
  return daysBetween(old.day, today) - 1 > old.rests ? 0 : old.streak;
}

export type PetMood = "sad" | "calm" | "glad" | "full";
export const moodOf = (joy: number): PetMood => (joy >= FULL_JOY ? "full" : joy >= GOOD_JOY ? "glad" : joy >= 35 ? "calm" : "sad");
export const petName = (value: unknown) => (typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}<>]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16) : "");
