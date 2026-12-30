// node scripts/career-sounds.mjs [folder] — draws the sounds of the career game. The same files live in the app (res/raw/career_s_*.wav).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const RATE = 16_000;
const out = process.argv[2] ?? "public/career/sound";
const prefix = process.argv[3] ?? "";

let seed = 7;
const noise = () => { seed = (seed * 16_807) % 2_147_483_647; return (seed / 1_073_741_823.5) - 1; };
const empty = (seconds) => new Float32Array(Math.round(seconds * RATE));
const add = (to, from, at = 0, loud = 1) => { const start = Math.round(at * RATE); for (let i = 0; i < from.length && start + i < to.length; i += 1) to[start + i] += from[i] * loud; return to; };

/** A struck tone: partials that fade, the high ones first. */
function bell(hz, seconds, partials = [[1, 1], [2.01, .45], [3.02, .2], [4.7, .12]]) {
  const wave = empty(seconds);
  for (let i = 0; i < wave.length; i += 1) {
    const t = i / RATE;
    for (const [ratio, loud] of partials) wave[i] += Math.sin(2 * Math.PI * hz * ratio * t) * loud * Math.exp(-t * (3 + ratio * 2.4) / seconds) * Math.min(1, t * 400);
  }
  return wave;
}

/** Noise through one resonance: a rustle, a step, a breath. */
function hiss(seconds, hz, width, shape) {
  const wave = empty(seconds), r = Math.exp(-Math.PI * width / RATE), a = 2 * r * Math.cos(2 * Math.PI * hz / RATE);
  let y1 = 0, y2 = 0;
  for (let i = 0; i < wave.length; i += 1) { const y = noise() * (1 - r) + a * y1 - r * r * y2; y2 = y1; y1 = y; wave[i] = y * shape(i / wave.length); }
  return wave;
}

/** One syllable of a toy voice: a buzz through three resonances of a mouth. pitch(part) in Hz. */
function voice(seconds, pitch, mouth, shape, breath = .12) {
  const wave = empty(seconds), state = mouth.map(() => [0, 0]);
  let phase = 0;
  for (let i = 0; i < wave.length; i += 1) {
    const part = i / wave.length;
    phase = (phase + pitch(part) / RATE) % 1;
    const source = (1 - 2 * phase) * .5 + noise() * breath;
    let sum = 0;
    mouth.forEach(([hz, width, loud], at) => {
      const r = Math.exp(-Math.PI * width / RATE), y = source * (1 - r) * 2 + 2 * r * Math.cos(2 * Math.PI * hz / RATE) * state[at][0] - r * r * state[at][1];
      state[at][1] = state[at][0]; state[at][0] = y; sum += y * loud;
    });
    wave[i] = sum * shape(part);
  }
  return wave;
}
const HA = [[760, 110, 1], [1_250, 130, .7], [2_600, 200, .3]];
const OO = [[430, 90, 1], [900, 110, .6], [2_400, 200, .2]];
const puff = (p) => Math.min(1, p * 9) * (1 - p) ** 1.3;
const swell = (p) => Math.sin(Math.PI * p) ** .7;

const SOUNDS = {
  tap: () => add(empty(.09), bell(520, .09, [[1, 1], [2.6, .3]])),
  crit: () => add(add(empty(.6), bell(1_760, .55)), bell(2_350, .5), .05, .8),
  coin: () => add(add(empty(.4), bell(988, .15)), bell(1_319, .33), .07),
  buy: () => add(add(add(empty(.45), bell(523, .2)), bell(659, .2), .07), bell(880, .3), .14),
  step: () => add(add(empty(.11), hiss(.1, 180, 160, (p) => (1 - p) ** 3), 0, 3), hiss(.04, 1_700, 900, (p) => (1 - p) ** 2), .01, .7),
  order: () => add(add(empty(.75), bell(1_568, .5)), bell(1_568, .5), .2, .9),
  rush: () => { const all = empty(.7); [659, 784, 988, 1_319].forEach((hz, at) => add(all, bell(hz, .3), at * .09)); return all; },
  up: () => { const all = empty(1.5); [[523, 0], [659, .13], [784, .26], [1_047, .42], [784, .62], [1_047, .75], [1_319, .75]].forEach(([hz, at]) => add(all, bell(hz, .7, [[1, 1], [2, .6], [3, .35], [4, .2]]), at)); return all; },
  page: () => add(add(empty(.42), hiss(.36, 3_200, 2_600, (p) => swell(p) * (.55 + .45 * Math.sin(p * 40)))), hiss(.1, 900, 700, (p) => (1 - p) ** 2), .3, .8),
  laugh: () => { const all = empty(1.05); [262, 277, 262, 240, 220, 200].forEach((hz, at) => { add(all, hiss(.05, 1_500, 1_400, swell), at * .165, .5); add(all, voice(.13, (p) => hz * (1.08 - .2 * p), HA, puff), at * .165 + .03, 1 - at * .09); }); return all; },
  joy: () => { const all = empty(.62); add(all, voice(.16, (p) => 200 + 60 * p, HA, puff)); add(all, voice(.42, (p) => 240 + 150 * Math.sin(Math.PI * Math.min(1, p * 1.25)), HA, swell), .16); return all; },
  cry: () => {
    const all = empty(1.7);
    [0, .2, .4].forEach((at, k) => { add(all, hiss(.09, 2_100, 1_500, swell), at, .6); add(all, voice(.12, (p) => 235 - k * 8 - 30 * p, OO, puff, .2), at + .07, .7); });
    add(all, voice(.95, (p) => 290 - 120 * p + 9 * Math.sin(p * 38), OO, swell, .16), .68);
    return all;
  },
};

mkdirSync(out, { recursive: true });
for (const [name, draw] of Object.entries(SOUNDS)) {
  const wave = draw(), top = wave.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-6), tail = Math.min(320, wave.length);
  const file = Buffer.alloc(44 + wave.length * 2);
  file.write("RIFF", 0); file.writeUInt32LE(36 + wave.length * 2, 4); file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22); file.writeUInt32LE(RATE, 24); file.writeUInt32LE(RATE * 2, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34);
  file.write("data", 36); file.writeUInt32LE(wave.length * 2, 40);
  wave.forEach((v, i) => file.writeInt16LE(Math.round((v / top) * 26_000 * Math.min(1, (wave.length - i) / tail)), 44 + i * 2));
  writeFileSync(path.join(out, `${prefix}${name}.wav`), file);
}
