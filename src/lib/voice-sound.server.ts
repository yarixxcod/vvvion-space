import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VoiceFormat } from "./voice-engines";

/** Every conversion of a sound goes through here: a file in a folder of its own, no network and a short time to live. */
async function run(input: Buffer, args: string[], ms = 40_000): Promise<Buffer | null> {
  const folder = await mkdtemp(join(tmpdir(), "vvvion-voice-"));
  try {
    const from = join(folder, "in"), to = join(folder, "out");
    await writeFile(from, input, { mode: 0o600 });
    const done = await new Promise<boolean>((resolve) => {
      const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-protocol_whitelist", "file", "-threads", "2", ...args.map((item) => item === "{in}" ? from : item === "{out}" ? to : item)], { stdio: "ignore", shell: false });
      const timer = setTimeout(() => child.kill("SIGKILL"), ms);
      child.on("error", () => { clearTimeout(timer); resolve(false); });
      child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
    });
    const out = done ? await readFile(to).catch(() => null) : null;
    return out?.length ? out : null;
  } finally { await rm(folder, { recursive: true, force: true }); }
}
export function wavOf(sound: Buffer, rate: number): Buffer {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(sound.length + 36, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(sound.length, 40);
  return Buffer.concat([head, sound]);
}
/** A recording or a video in any format becomes the plain sound the engines understand: one channel, 24 kHz, no silence at the ends, from 3 to 30 seconds. */
export async function plainSample(input: Buffer): Promise<{ wav: Buffer; seconds: number } | null> {
  const cut = "silenceremove=start_periods=1:start_threshold=-45dB,highpass=f=60,loudnorm=I=-18:TP=-2";
  for (const filter of [["-af", cut], []]) {
    const sound = await run(input, ["-i", "{in}", "-map", "0:a:0", "-vn", ...filter, "-t", "30", "-ac", "1", "-ar", "24000", "-f", "s16le", "{out}"]);
    if (sound && sound.length >= 3 * 48_000) return { wav: wavOf(sound, 24_000), seconds: sound.length / 48_000 };
  }
  return null;
}
/** A longer recording for the tools that change or clean it. */
export const speechFile = (input: Buffer, seconds: number) => run(input, ["-i", "{in}", "-map", "0:a:0", "-vn", "-t", String(seconds), "-ac", "1", "-ar", "44100", "-b:a", "128k", "-f", "mp3", "{out}"]);
const CODEC: Record<VoiceFormat, string[]> = { mp3: ["-b:a", "160k", "-f", "mp3"], wav: ["-ar", "44100", "-f", "wav"], ogg: ["-c:a", "libopus", "-b:a", "96k", "-f", "ogg"] };
export const turned = (input: Buffer, format: VoiceFormat) => run(input, ["-i", "{in}", "-map", "0:a:0", "-vn", ...CODEC[format], "{out}"]);
/** Several phrases one after another with a breath between them. */
export async function joined(parts: Buffer[]): Promise<Buffer | null> {
  const sounds = await Promise.all(parts.map((part) => run(part, ["-i", "{in}", "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "44100", "-f", "s16le", "{out}"])));
  if (sounds.some((sound) => !sound)) return null;
  const breath = Buffer.alloc(Math.round(44_100 * 0.28) * 2);
  return wavOf(Buffer.concat(sounds.flatMap((sound, at) => (at ? [breath, sound!] : [sound!]))), 44_100);
}
