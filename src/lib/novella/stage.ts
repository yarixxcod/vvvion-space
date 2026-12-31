import faces from "./faces.json";
import sound from "./sound.json";
import type { Look } from "./novella";

type Rect = number[];
type Face = { size: number[]; face: Rect; eyes: Rect; mouth: Rect; row: number; colors: string[]; emotions: string[]; sheet: number[] };
export const FACES = faces as unknown as Record<string, Face>;
/** How the light of a place lies on a person: the same numbers are in the app. */
export const LIGHT: Record<string, [number, number, number]> = { canal: [222, 226, 246], courtyard: [178, 186, 222], staircase: [232, 234, 226], flat: [255, 243, 228], bedroom: [250, 226, 200], dawn: [255, 236, 232], gala: [255, 230, 196], balcony: [196, 206, 246], shop: [255, 226, 188], vault: [204, 176, 142], morning: [255, 246, 240], roof: [186, 196, 240] };
const pictures = new Map<string, Promise<HTMLImageElement>>();
export function picture(name: string): Promise<HTMLImageElement> {
  let known = pictures.get(name);
  if (!known) {
    known = new Promise((done, fail) => { const one = new Image(); one.onload = () => done(one); one.onerror = () => { pictures.delete(name); fail(new Error(name)); }; one.src = `/novella/${name}.webp`; });
    known.catch(() => undefined);
    pictures.set(name, known);
  }
  return known;
}
export const bodyOf = (who: string, wear: string, look: Look, bodies: Record<string, string>) => (who === "alisa" ? `alisa-${wear}-${look.hair}` : who === "dmitry" ? `dmitry-${bodies.dmitry ?? "coat"}` : who);
export const faceOf = (who: string, bodies: Record<string, string>) => (who === "dmitry" && bodies.dmitry === "bare" ? "bare" : who);

/** A person who breathes, blinks and speaks: one still body and pieces of the face laid over it. */
export class Actor {
  private body: HTMLImageElement | null = null; private sheet: HTMLImageElement | null = null; private face: Face | null = null;
  private wanted = ""; private mood = "calm"; private eyes = "green"; private light: [number, number, number] = [255, 255, 255];
  private shut = false; private mouth = 0; private talking = false; private timers: number[] = []; private drawn = "";
  constructor(private canvas: HTMLCanvasElement, private still: boolean) { this.blink(); this.speak(); }
  async show(body: string, face: string, mood: string, eyes: string, light: [number, number, number]) {
    this.mood = mood; this.eyes = eyes; this.light = light;
    const key = `${body}|${face}`;
    if (this.wanted !== key) {
      this.wanted = key;
      try {
        const [one, two] = await Promise.all([picture(body), picture(`face-${face}`)]);
        if (this.wanted !== key) return;
        this.body = one; this.sheet = two; this.face = FACES[face]!;
      } catch { if (this.wanted === key) this.wanted = ""; return; }
    }
    this.paint();
  }
  talk(on: boolean) { this.talking = on; if (!on && this.mouth) { this.mouth = 0; this.paint(); } }
  private blink() { this.timers[0] = window.setTimeout(() => { if (this.still) return; this.shut = true; this.paint(); this.timers[1] = window.setTimeout(() => { this.shut = false; this.paint(); this.blink(); }, 130); }, 1_800 + Math.random() * 3_600); }
  private speak() { this.timers[2] = window.setInterval(() => { if (!this.talking || this.still) return; const next = [0, 1, 2, 1, 2, 0, 1][Math.floor(Math.random() * 7)]!; if (next !== this.mouth) { this.mouth = next; this.paint(); } }, 95); }
  private paint() {
    const { body, sheet, face } = this, pen = this.canvas.getContext("2d");
    if (!body || !sheet || !face || !pen) return;
    const key = `${this.wanted}|${this.mood}|${this.eyes}|${this.shut}|${this.mouth}|${this.light}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const [w, h] = face.size as [number, number];
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    pen.globalCompositeOperation = "source-over";
    pen.clearRect(0, 0, w, h);
    pen.drawImage(body, 0, 0);
    const row = Math.max(0, face.emotions.indexOf(this.mood)) * face.row, column = Math.max(0, face.colors.indexOf(this.eyes)), side = face.face[2]! * face.colors.length;
    const put = (x: number, y: number, to: Rect) => pen.drawImage(sheet, x, y, to[2]!, to[3]!, to[0]!, to[1]!, to[2]!, to[3]!);
    put(column * face.face[2]!, row, face.face);
    if (this.mouth) put(side + (this.mouth - 1) * face.mouth[2]!, row + face.eyes[3]!, face.mouth);
    if (this.shut) put(side, row, face.eyes);
    pen.globalCompositeOperation = "multiply";
    pen.fillStyle = `rgb(${this.light.join(",")})`;
    pen.fillRect(0, 0, w, h);
    pen.globalCompositeOperation = "destination-in";
    pen.drawImage(body, 0, 0);
  }
  leave() { window.clearTimeout(this.timers[0]); window.clearTimeout(this.timers[1]); window.clearInterval(this.timers[2]); this.wanted = ""; }
}

/** Music and the noise of a place go in circles without a seam: the recording holds a little more than one circle on both sides. */
export class Sounds {
  private context: AudioContext | null = null; private master: GainNode | null = null;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private playing: Record<"m" | "a", { name: string; gain: GainNode; source: AudioBufferSourceNode } | null> = { m: null, a: null };
  private wanted: Record<"m" | "a", string> = { m: "", a: "" };
  on = true;
  /** The first call has to come from a touch. */
  wake() {
    try {
      if (!this.context) { this.context = new AudioContext(); this.master = this.context.createGain(); this.master.gain.value = this.on ? 1 : 0; this.master.connect(this.context.destination); }
      if (this.context.state === "suspended") void this.context.resume().catch(() => undefined);
    } catch { /* a browser without sound still plays */ }
  }
  toggle(on: boolean) { this.on = on; if (this.master && this.context) this.master.gain.setTargetAtTime(on ? 1 : 0, this.context.currentTime, .08); }
  pause(hidden: boolean) { if (hidden) void this.context?.suspend().catch(() => undefined); else if (this.context) void this.context.resume().catch(() => undefined); }
  private read(name: string) {
    let known = this.buffers.get(name);
    if (!known) { known = fetch(`/novella/${name}.m4a`).then((answer) => { if (!answer.ok) throw new Error(name); return answer.arrayBuffer(); }).then((bytes) => this.context!.decodeAudioData(bytes)); known.catch(() => this.buffers.delete(name)); this.buffers.set(name, known); }
    return known;
  }
  async circle(kind: "m" | "a", name: string) {
    if (this.wanted[kind] === name) return;
    this.wanted[kind] = name;
    const old = this.playing[kind], live = this.context;
    if (!live || !this.master) { this.wanted[kind] = ""; return; }
    if (old) { old.gain.gain.setTargetAtTime(0, live.currentTime, .4); old.source.stop(live.currentTime + 2.2); this.playing[kind] = null; }
    if (!name) return;
    try {
      const buffer = await this.read(name);
      if (this.wanted[kind] !== name || this.context !== live) return;
      const source = live.createBufferSource(), gain = live.createGain(), length = (sound.loops as Record<string, number>)[name] ?? buffer.duration - 1;
      source.buffer = buffer; source.loop = true; source.loopStart = .5; source.loopEnd = Math.min(buffer.duration, .5 + length);
      gain.gain.value = 0; gain.gain.setTargetAtTime(kind === "m" ? .42 : .34, live.currentTime, .5);
      source.connect(gain).connect(this.master); source.start(0, .5);
      this.playing[kind] = { name, gain, source };
    } catch { if (this.wanted[kind] === name) this.wanted[kind] = ""; }
  }
  async once(name: string, loud = .7) {
    const live = this.context;
    if (!live || !this.master || !this.on) return;
    try { const buffer = await this.read(name); if (this.context !== live) return; const source = live.createBufferSource(), gain = live.createGain(); source.buffer = buffer; gain.gain.value = loud; source.connect(gain).connect(this.master); source.start(); } catch { /* silence is no trouble */ }
  }
  /** The murmur of a voice while the words appear. */
  murmur(who: string) {
    const live = this.context;
    if (!live || !this.master || !this.on) return;
    const base = { alisa: 232, elena: 214, anna: 196, sasha: 330, dmitry: 112, kirill: 126, viktor: 96 }[who] ?? 180, tone = live.createOscillator(), mouth = live.createBiquadFilter(), gain = live.createGain(), at = live.currentTime;
    tone.type = "sawtooth"; tone.frequency.setValueAtTime(base * (.94 + Math.random() * .16), at); tone.frequency.linearRampToValueAtTime(base * (.9 + Math.random() * .14), at + .07);
    mouth.type = "bandpass"; mouth.frequency.value = base * (2.6 + Math.random() * 2.4); mouth.Q.value = 2.2;
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(.05, at + .016); gain.gain.linearRampToValueAtTime(0, at + .078);
    tone.connect(mouth).connect(gain).connect(this.master); tone.start(at); tone.stop(at + .09);
  }
  close() { const old = this.context; this.context = null; this.master = null; this.playing = { m: null, a: null }; this.wanted = { m: "", a: "" }; this.buffers.clear(); void old?.close().catch(() => undefined); }
}
