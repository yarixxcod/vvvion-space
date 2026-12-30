/** The sounds of the career game: drawn by scripts/career-sounds.mjs, read once, played over the music. */
export type CareerSound = "tap" | "crit" | "coin" | "buy" | "step" | "order" | "rush" | "up" | "page" | "laugh" | "joy" | "cry";

let context: AudioContext | null = null;
const ready = new Map<CareerSound, Promise<AudioBuffer>>();

/** The first call has to come from a touch: a browser lets no page sound by itself. */
export function playCareerSound(name: CareerSound, loud = .5): void {
  try {
    const live = context ??= new AudioContext();
    if (live.state === "suspended") void live.resume().catch(() => undefined);
    let data = ready.get(name);
    if (!data) {
      data = fetch(`/career/sound/${name}.wav`).then((answer) => { if (!answer.ok) throw new Error(String(answer.status)); return answer.arrayBuffer(); }).then((bytes) => live.decodeAudioData(bytes));
      data.catch(() => ready.delete(name));
      ready.set(name, data);
    }
    void data.then((buffer) => {
      if (live !== context) return;
      const source = live.createBufferSource(), gain = live.createGain();
      source.buffer = buffer;
      gain.gain.value = loud;
      source.connect(gain).connect(live.destination);
      source.start();
    }, () => undefined);
  } catch { /* a browser without sound still plays */ }
}

export function closeCareerSound(): void {
  const old = context;
  context = null;
  ready.clear();
  void old?.close().catch(() => undefined);
}
