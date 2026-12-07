// Package selection, not authorization. Each tool must still check identity and consent.
const calendar = /календар|расписани|напомни|напоминани|запланиру|встреч[ауеи]|событи[еяй]|свободн.{0,15}(врем|слот)|\b(calendar|schedule|reschedule|appointment|meeting|event|remind(?:er)?|free slots?)\b|күнтізбе|кездесу|еске сал|бос уақыт/iu;
const web = /https?:\/\/|(?:ищи|поиск|поищи|найди|проверь|глянь|посмотри|узнай).{0,50}(?:интернет|онлайн|сайт|свеж|актуаль|цен|погод|новост)|(?:погод[ауеы]|новост[иья]|курс валют|актуальн.{0,10}цен)|\b(weather|news|search the web|look up|browse|check online|find online|current price)\b|ауа райы|жаңалық|интернеттен/iu;
const webImage = /(?:ищи|поищи|найди|скачай|пришли).{0,24}(?:фото|картинк|изображен)|\b(?:find|search for|fetch|download|attach)\b.{0,24}\b(?:image|photo|picture)s?\b|сурет.{0,15}тап/iu;
const image = /(?:нарисуй|сгенерируй|создай|сделай|перерисуй).{0,35}(?:картинк|изображен|рисунок|логотип|фото)|(?:^|\s)нарисуй|\b(?:draw|generate an? image|create an? image|paint a)\b|сурет сал/iu;
const files = /\b(?:file|folder|directory|artifact|disk|spreadsheet|repository|codebase|source code)s?\b|(?:файл|папк|директори|артефакт|репозитор|сайт|сохрани|код|на диске)|құжат|файл|қалта/iu;
const memory = /\b(?:remember|forget|memory|about me|my name is)\b|запомни|забудь|помнишь|память|обо мне|про меня|меня зовут|мен туралы|есте сақта|ұмыт/iu;
const follow = /^(?:да[,.! ]|подтверждаю|согласен|давай|ок[.! ]*$|продолж(?:и|ай)|выбираю|вариант|модель|confirm|yes[.! ]*$|continue|use (?:the|model)|go ahead|жалғастыр|иә[.! ]*$)/iu;

export function chatIntent(current: string, previousUser = "") {
  const text = current.trim().slice(0, 4_000);
  const continued = text.length <= 180 && follow.test(text) ? previousUser.slice(0, 4_000) : "";
  const wants = (pattern: RegExp) => pattern.test(text) || Boolean(continued && pattern.test(continued));
  return { calendar: wants(calendar), web: wants(web) || wants(webImage), webImage: wants(webImage),
    image: wants(image), files: wants(files), memory: wants(memory) };
}

export function matchesMcpIntent(current: string, labels: readonly (string | undefined)[]) {
  const normalize = (s: string): string[] => s.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
  const words = normalize(current.slice(0, 4_000));
  if (words.includes("mcp") || words.includes("мсп")) return true;
  const text = ` ${words.join(" ")} `;
  return labels.some((label) => {
    const name = normalize(label?.slice(0, 100) ?? "").join(" ");
    return name.length >= 3 && text.includes(` ${name} `);
  });
}

export function requestedImageModel(text: string, models: { name: string; displayName: string }[], fallback?: string) {
  const normalize = (value: string) => value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
  const input = ` ${normalize(text.slice(0, 4_000))} `;
  const selection = /^(?:выбираю|модель|use (?:the )?(?:model )?|таңдаймын)\s|(?:на модели|через модель|using|with model)\s/iu.test(text.trim());
  const candidates = models.filter((row) => {
    const names = [normalize(row.name), normalize(row.displayName)].filter(name => name.length >= 3);
    return names.some(name => input.trim() === name || (selection && input.includes(` ${name} `)));
  });
  if (candidates.length === 1) return candidates[0]!.name;
  if (selection || candidates.length > 1) return null;
  return models.find(row => row.name === fallback?.trim())?.name ?? null;
}
