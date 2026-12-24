/** Queue arithmetic without any state of its own, so it can be tested apart from the player. */
export type RepeatMode = "off" | "all" | "one";

export type Order = { length: number; index: number; shuffle: boolean; repeat: RepeatMode; bag: readonly number[] };

/** Random order of everything but the current track. The last one plays next. */
export function shuffled(length: number, index: number, random: () => number = Math.random): number[] {
  const rest = Array.from({ length }, (_, at) => at).filter((at) => at !== index);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j]!, rest[i]!];
  }
  return rest;
}

/** Which track plays after this one by itself, or -1 at the end of the queue. */
export function following({ length, index, shuffle, repeat, bag }: Order, skipOne = false): number {
  if (!length) return -1;
  if (repeat === "one" && !skipOne) return index;
  if (length === 1) return repeat === "off" ? -1 : 0;
  if (shuffle) return bag.at(-1) ?? -1;
  if (index + 1 < length) return index + 1;
  return repeat === "off" ? -1 : 0;
}

/** Where an entry stands after another one moved. */
export function movedIndex(at: number, from: number, to: number): number {
  if (at === from) return to;
  if (from < at && to >= at) return at - 1;
  if (from > at && to <= at) return at + 1;
  return at;
}

export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

/** Positions kept in the history or the shuffle bag after `count` entries appeared at `at`. */
export const shiftedIn = (list: readonly number[], at: number, count: number) => list.map((item) => (item >= at ? item + count : item));
export const shiftedOut = (list: readonly number[], at: number) => list.filter((item) => item !== at).map((item) => (item > at ? item - 1 : item));
