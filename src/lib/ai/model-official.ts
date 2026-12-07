import { publicBenchKeys } from "./bench-data.ts";
import type { AiBenchModel } from "./bench-types.ts";

// Small, exact-name fallback for public specifications absent from a dataset.
// These describe the publisher's model, not VVVion's provider limit or price.
const openDocs: Record<string, NonNullable<AiBenchModel["official"]>> = Object.freeze({
  "ernie-5-5-flash": {
    developer: "Baidu", contextWindow: 1_000_000,
    sourceUrl: "https://intl.cloud.baidu.com/en/doc/qianfan/s/7m95lyy43-intl-en",
  },
  "ernie-5-5-flash-preview": {
    developer: "Baidu", contextWindow: 1_000_000,
    sourceUrl: "https://intl.cloud.baidu.com/en/doc/qianfan/s/7m95lyy43-intl-en",
  },
  "deepseek-4-1-flash": {
    developer: "DeepSeek", contextWindow: 1_048_576,
    sourceUrl: "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash",
  },
});

export function addOfficialModelFacts(model: AiBenchModel): AiBenchModel {
  const facts = publicBenchKeys(model.name).find(key => Object.hasOwn(openDocs, key));
  return facts && model.kind === "chat" ? { ...model, official: openDocs[facts] } : model;
}
