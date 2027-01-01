import type { AlarmSound } from "./alarm";

/** Plays the sound in a circle until the returned function is called. */
export function playAlarmSound(id: AlarmSound, rising: boolean): () => void {
  let over = false, context: AudioContext | null = null;
  try {
    const audio = context = new AudioContext(), volume = audio.createGain();
    volume.gain.value = rising ? .05 : .9;
    if (rising) volume.gain.linearRampToValueAtTime(.9, audio.currentTime + 30);
    volume.connect(audio.destination);
    void audio.resume().catch(() => undefined);
    void fetch(`/alarm/${id}.m4a`).then((answer) => answer.arrayBuffer()).then((bytes) => audio.decodeAudioData(bytes)).then((buffer) => { if (over) return; const source = audio.createBufferSource(); source.buffer = buffer; source.loop = true; source.connect(volume); source.start(); }).catch(() => undefined);
  } catch { /* a browser without sound */ }
  return () => { if (over) return; over = true; void context?.close().catch(() => undefined); };
}
export function tryAlarmSound(id: AlarmSound, ms: number): () => void { const stop = playAlarmSound(id, false), timer = setTimeout(stop, ms); return () => { clearTimeout(timer); stop(); }; }
