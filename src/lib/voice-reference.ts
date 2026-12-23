// Normalize Fish references in the browser; the server validates the canonical PCM header.
export async function normalizeVoiceReference(file: File): Promise<ArrayBuffer> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration < 3 || decoded.duration > 30) throw new Error("reference");
    const frames = Math.floor(decoded.duration * 24000);
    const offline = new OfflineAudioContext(1, frames, 24000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const samples = (await offline.startRendering()).getChannelData(0);
    const out = new ArrayBuffer(44 + frames * 2),
      data = new DataView(out);
    const tag = (offset: number, value: string) => {
      for (let i = 0; i < value.length; i++) data.setUint8(offset + i, value.charCodeAt(i));
    };
    tag(0, "RIFF");
    data.setUint32(4, out.byteLength - 8, true);
    tag(8, "WAVE");
    tag(12, "fmt ");
    data.setUint32(16, 16, true);
    data.setUint16(20, 1, true);
    data.setUint16(22, 1, true);
    data.setUint32(24, 24000, true);
    data.setUint32(28, 48000, true);
    data.setUint16(32, 2, true);
    data.setUint16(34, 16, true);
    tag(36, "data");
    data.setUint32(40, frames * 2, true);
    for (let i = 0; i < frames; i++)
      data.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
    return out;
  } finally {
    await context.close();
  }
}
