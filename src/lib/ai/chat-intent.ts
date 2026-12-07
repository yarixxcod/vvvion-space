/** Validate a requested image generator against the published catalog. */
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
/** Explicit model choices must exist; an ordinary request can use the configured
 * default (or first published model) without waiting for text-model tool markup. */
export function defaultRequestedImageModel(text: string, models: { name: string; displayName: string }[], fallback?: string) {
  const selected = requestedImageModel(text, models, fallback);
  const named = /^(?:выбираю|модель|use (?:the )?(?:model )?|таңдаймын)\s|(?:на модели|через модель|using|with model)\s/iu.test(text.trim());
  return selected ?? (named ? null : models[0]?.name ?? null);
}
