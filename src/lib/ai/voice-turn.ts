/** Short pauses inside a phrase are kept; silence alone never becomes a request. */
export function voiceBoundary(now: number, started: number, lastSpeech: number, voicedMs: number) {
  if (now - started >= 30_000) return voicedMs >= 240 ? "send" : "discard";
  if (voicedMs >= 240 && now - lastSpeech >= 1100) return "send";
  if (voicedMs < 240 && now - started >= 8000) return "discard";
  return "wait";
}

export function voiceText(raw: string, max = 2400) {
  return raw
    .replace(/\[\[like\]\]/g, "")
    .replace(/\[\[sticker:[^\]]*\]\]/g, "")
    .replace(/```[\s\S]*?```/g, " Код оставлен в чате. ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`#>|~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Splits speech at sentence ends. The first part is short, so the voice starts sooner. */
export function speechChunks(text: string, first = 160, max = 420): string[] {
  const out: string[] = [];
  let rest = text.replace(/\s+/g, " ").trim();
  while (rest) {
    const limit = out.length ? max : first;
    if (rest.length <= limit) {
      out.push(rest);
      break;
    }
    const window = rest.slice(0, limit + 1);
    let cut = -1;
    for (const match of window.matchAll(/[.!?…]["»”)]*(?=\s)/g)) cut = match.index + match[0].length;
    if (cut < 24) {
      const soft = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(": "));
      cut = soft >= 24 ? soft + 1 : window.lastIndexOf(" ");
    }
    if (cut < 1) cut = limit;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  // A one-letter tail is not worth a separate request and some providers reject it.
  if (out.length > 1 && out[out.length - 1].length < 3) out.splice(-2, 2, out.slice(-2).join(" "));
  return out;
}
export const VOICE_PROMPT =
  "Сейчас идёт голосовой звонок. Отвечай естественно, короткими фразами, обычно 1–3 предложения. Не используй Markdown, таблицы, ссылки и служебные метки в устном ответе. Если нужен код или длинный материал, оставь его в чате и кратко объясни голосом. Не заявляй об успешном действии до подтверждения инструмента. Сохраняй выбранную роль и контекст беседы.";
