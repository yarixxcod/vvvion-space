/** Two notes made by the browser itself: nothing to load, and it starts at once. */
export function ring(incoming: boolean): () => void {
  let context: AudioContext | null = null;
  try { context = new AudioContext(); } catch { return () => undefined; }
  const live = context;
  void live.resume().catch(() => undefined);
  const out = live.createGain();
  out.gain.value = incoming ? 0.16 : 0.06;
  out.connect(live.destination);
  const note = (hertz: number, at: number, long: number) => {
    const voice = live.createOscillator();
    const loud = live.createGain();
    voice.type = incoming ? "triangle" : "sine";
    voice.frequency.value = hertz;
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(1, at + 0.03);
    loud.gain.setValueAtTime(1, at + long - 0.08);
    loud.gain.exponentialRampToValueAtTime(0.001, at + long);
    voice.connect(loud).connect(out);
    voice.start(at);
    voice.stop(at + long + 0.02);
  };
  const play = () => {
    const at = live.currentTime + 0.05;
    if (incoming) [659, 784, 988, 784].forEach((hertz, index) => note(hertz, at + index * 0.21, 0.3)); else note(425, at, 1);
  };
  play();
  const timer = window.setInterval(play, incoming ? 2_100 : 4_000);
  return () => { window.clearInterval(timer); void live.close().catch(() => undefined); };
}
