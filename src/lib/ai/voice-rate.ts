/** Starting any voice pauses the others, including a reply being read aloud. */
export const VOICE_START = "vvvion:voice-start";
export const VOICE_RATE_KEY = "vvvion.voice.rate";
export const VOICE_RATES = [1, 1.25, 1.5, 2] as const;

export function readVoiceRate(): number {
  try {
    const saved = Number(localStorage.getItem(VOICE_RATE_KEY));
    return (VOICE_RATES as readonly number[]).includes(saved) ? saved : 1;
  } catch { return 1; }
}
export function nextVoiceRate(rate: number): number {
  const next = VOICE_RATES[(VOICE_RATES.indexOf(rate as (typeof VOICE_RATES)[number]) + 1) % VOICE_RATES.length]!;
  try { localStorage.setItem(VOICE_RATE_KEY, String(next)); } catch { /* optional */ }
  return next;
}
