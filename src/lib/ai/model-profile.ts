export type ModelProfile = {
  tools: "native" | "json";
  core: "full" | "lite";
  maxOutputTokens: number;
  parallelCalls: boolean;
  reasoning: { first: "low" | "medium"; rest: "low" | "medium" };
};

/** The most one answer may take together with the thinking. A provider that allows less says so, and the request goes again without the number. */
export const ANSWER_TOKENS = 32_768;

export function modelProfile(model: string, providerKind: "builtin" | "custom" = "builtin", nativeTools?: boolean): ModelProfile {
  const name = model.toLowerCase();
  // BYOK endpoints use the OpenAI-compatible format unless configured otherwise.
  // A server may still reject native tools; the router then adapts on that slot.
  if (providerKind === "custom" ? nativeTools === false : /ernie/.test(name)) {
    return { tools: "json", core: "lite", maxOutputTokens: 16_384, parallelCalls: false, reasoning: { first: "low", rest: "low" } };
  }
  if (/deepseek|qwen/.test(name)) {
    return { tools: "native", core: "full", maxOutputTokens: ANSWER_TOKENS, parallelCalls: true, reasoning: { first: "low", rest: "low" } };
  }
  return { tools: "native", core: "full", maxOutputTokens: ANSWER_TOKENS, parallelCalls: true, reasoning: { first: "medium", rest: "low" } };
}
