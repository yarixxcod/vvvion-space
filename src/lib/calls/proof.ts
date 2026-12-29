/**
 * Four pictures both sides of a call compare aloud. They come from the keys of the two devices, so a server that put itself in the
 * middle would show different ones. The caller first sends only a hash of a random number and opens it after the other number has
 * come: nobody can pick keys until the pictures happen to match. The app does the same (call/CallProof.kt).
 */
export const PROOF_SIGNS = [
  ["🐶", "собака", "dog"], ["🐱", "кот", "cat"], ["🦊", "лиса", "fox"], ["🐻", "медведь", "bear"], ["🐼", "панда", "panda"], ["🦁", "лев", "lion"], ["🐸", "лягушка", "frog"], ["🐵", "обезьяна", "monkey"],
  ["🐧", "пингвин", "penguin"], ["🦉", "сова", "owl"], ["🦄", "единорог", "unicorn"], ["🐝", "пчела", "bee"], ["🦋", "бабочка", "butterfly"], ["🐢", "черепаха", "turtle"], ["🐙", "осьминог", "octopus"], ["🐳", "кит", "whale"],
  ["🌵", "кактус", "cactus"], ["🌲", "ёлка", "pine"], ["🌻", "подсолнух", "sunflower"], ["🍁", "лист", "leaf"], ["🍄", "гриб", "mushroom"], ["🌍", "планета", "planet"], ["🌙", "месяц", "moon"], ["⭐", "звезда", "star"],
  ["🔥", "огонь", "fire"], ["🌈", "радуга", "rainbow"], ["⚡", "молния", "lightning"], ["☂️", "зонт", "umbrella"], ["🍎", "яблоко", "apple"], ["🍌", "банан", "banana"], ["🍉", "арбуз", "watermelon"], ["🍓", "клубника", "strawberry"],
  ["🍒", "вишня", "cherry"], ["🍋", "лимон", "lemon"], ["🥕", "морковь", "carrot"], ["🌽", "кукуруза", "corn"], ["🍞", "хлеб", "bread"], ["🧀", "сыр", "cheese"], ["🍕", "пицца", "pizza"], ["🎂", "торт", "cake"],
  ["⚽", "мяч", "ball"], ["🎸", "гитара", "guitar"], ["🎺", "труба", "trumpet"], ["🥁", "барабан", "drum"], ["🎲", "кубик", "dice"], ["🎯", "мишень", "target"], ["🏆", "кубок", "cup"], ["🎁", "подарок", "gift"],
  ["🚗", "машина", "car"], ["🚲", "велосипед", "bicycle"], ["🚀", "ракета", "rocket"], ["⛵", "парусник", "sailboat"], ["✈️", "самолёт", "plane"], ["🚂", "поезд", "train"], ["⚓", "якорь", "anchor"], ["🏠", "дом", "house"],
  ["🔑", "ключ", "key"], ["💡", "лампа", "lamp"], ["⏰", "будильник", "alarm clock"], ["📚", "книги", "books"], ["✂️", "ножницы", "scissors"], ["🔔", "колокол", "bell"], ["👑", "корона", "crown"], ["💎", "алмаз", "diamond"],
] as const;
export type ProofSign = (typeof PROOF_SIGNS)[number];

const HEX = /^[0-9a-f]{64}$/;
const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
export const digest = async (text: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
/** The fingerprint of the key in a letter. Several different ones are not trusted at all. */
export function keyOf(sdp: string): string | null {
  const all = new Set([...sdp.matchAll(/^a=fingerprint:(\S+) ([0-9a-f:]+)\s*$/gim)].map((hit) => `${hit[1]!.toLowerCase()} ${hit[2]!.toLowerCase().replaceAll(":", "")}`));
  return all.size === 1 ? [...all][0]! : null;
}
export async function signsOf(caller: string, callee: string, one: string, two: string): Promise<ProofSign[]> {
  const all = await digest(`vvvion-call-1|${caller}|${callee}|${one}|${two}`);
  return [0, 1, 2, 3].map((at) => PROOF_SIGNS[parseInt(all.slice(at * 2, at * 2 + 2), 16) % PROOF_SIGNS.length]!);
}

export type ProofLetter = { sdp: string; commit?: unknown; nonce?: unknown };
/** One call. [show] gets the pictures, or null when the keys changed in the middle: then nothing can be compared any more. */
export class CallProof {
  private readonly own = hex(crypto.getRandomValues(new Uint8Array(32)));
  private near: string | null = null;
  private far: string | null = null;
  private commit = "";
  private other = "";
  private shown = false;
  private broken = false;
  private readonly show: (signs: ProofSign[] | null) => void;
  constructor(show: (signs: ProofSign[] | null) => void) { this.show = show; }
  private spoil() { this.broken = true; if (this.shown) this.show(null); }
  private hold(side: "near" | "far", sdp: string) {
    const key = keyOf(sdp);
    if (!key || this[side] && this[side] !== key) this.spoil(); else this[side] = key;
  }
  /** What goes along with an own letter. */
  async write(type: "offer" | "answer", sdp: string): Promise<{ commit?: string; nonce?: string }> {
    this.hold("near", sdp);
    return type === "offer" ? { commit: await digest(this.own) } : this.commit ? { nonce: this.own } : {};
  }
  /** Reads a letter of the other side. The answer to an answer is the own number, now that nothing can be changed. */
  async read(type: "offer" | "answer", letter: ProofLetter): Promise<string | null> {
    this.hold("far", letter.sdp);
    const word = type === "offer" ? letter.commit : letter.nonce;
    if (typeof word !== "string" || !HEX.test(word)) return null;
    if (type === "offer") { if (this.commit && this.commit !== word) this.spoil(); this.commit ||= word; return null; }
    if (this.other) { if (this.other !== word) this.spoil(); return null; }
    this.other = word;
    if (this.near && this.far) await this.done(this.near, this.far, this.own, word);
    return this.own;
  }
  async open(nonce: unknown): Promise<void> {
    if (this.other || !this.commit || typeof nonce !== "string" || !HEX.test(nonce)) return;
    if (await digest(nonce) !== this.commit) { this.spoil(); return; }
    this.other = nonce;
    if (this.near && this.far) await this.done(this.far, this.near, nonce, this.own);
  }
  private async done(caller: string, callee: string, one: string, two: string) {
    const signs = await signsOf(caller, callee, one, two);
    if (this.broken) return;
    this.shown = true;
    this.show(signs);
  }
}
