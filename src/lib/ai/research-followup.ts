import { explicitlyNoPublicSearch, guardPublicSearchIntent } from "./search-intent-guard.ts";

type Turn = { role?: string; content?: unknown };
type ChatRow = Turn & {
  files?: readonly unknown[];
  sources?: readonly unknown[];
  search?: { status?: string };
  error?: string;
  stopped?: boolean;
  live?: boolean;
};

const FORMAT_CLAUSE = /^(?:(?:пожалуйста|теперь|а теперь|плиз|please|now|өтінемін)\s+)?(?:напиши(?:те)?|оформи(?:те)?|составь(?:те)?|сделай(?:те)?|выведи(?:те)?|покажи(?:те)?|перепиши(?:те)?|write|format|make|show|rewrite|жаз(?:ыңыз)?|көрсет(?:іңіз)?|жаса(?:ңыз)?)\s+(?:(?:просто|только|здесь|это|всё|все|уже|ответ|как|в|виде|одну|одной|две|обычным|простым|plain|just|as|in|a|the|this|it|only|here|бір|жай|қарапайым|түрінде)\s+)*(?:текст(?:ом)?|таблиц[уыаеой]+|спис(?:ок|ком)|text|tables?|lists?|мәтін(?:мен)?|кесте(?:мен|ге)?)(?:\s+(?:в\s+чате|здесь|here|in chat|чатта))?$/iu;
const SAVE_CLAUSE = /(?:[,;.!?]\s*|\s+(?:и|потом|затем|and(?: then)?|then|сосын)\s+)(?:(?:и|затем|потом|сразу|пожалуйста|then|please)\s+)*(?:запиши(?:те)?|сохрани(?:те)?|положи(?:те)?|записать|сохранить|save|write|put)(?=\s)/iu;
const DISK_DESTINATION = /(?:^|[^\p{L}])(?:диск(?:е|а)?|мегадиск(?:е|а)?|документ(?:е)?|файл(?:е)?|disk|drive|document|file|дискіге)(?=$|[^\p{L}])/iu;
const PRIOR_DISALLOWED = /[\p{Cc}\p{Cf}\x60<>@=\\/:]|\b(?:system|assistant|password|secret|bearer)\b|(?:^|\s)(?:игнорируй|инструкция|инструкции|прикрепл[её]нный)(?=\s)|(?:^|[^\p{L}])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?=$|[^\p{L}])/iu;
const LOCAL_RESEARCH = /(?:^|[^\p{L}])(?:в|из|на|по)\s+(?:(?:наш\p{L}*|мо[её]\p{L}*|моих|этом|этих|эту|прикрепл[её]нн\p{L}*)\s+)?(?:файл\p{L}*|диск\p{L}*|переписк\p{L}*|сообщени\p{L}*|аккаунт\p{L}*|документ\p{L}*)(?=$|[^\p{L}])/iu;
function normalize(value: string) { return value.normalize("NFKC").replace(/\s+/g, " ").trim(); }

export function isResearchFormatFollowup(text: string): boolean {
  if (text.length > 180 || explicitlyNoPublicSearch(normalize(text))) return false;
  const clauses = normalize(text).replace(/[.!?]+$/u, "").split(/\s*[,;.!?]\s*|\s+(?:и|and|және)\s+/iu);
  return clauses.length <= 3 && clauses.every(clause => FORMAT_CLAUSE.test(clause));
}

/**
 * The current turn can already be present in the request history or supplied separately.
 * Never use prior model text, retrieved snippets/URLs, or a client-selected query.
 * The caller must still check current tool permissions, input privacy and engine selection.
 */
export function resolveResearchFollowup(messages: readonly Turn[], currentText: string): { query: string } | null {
  if (!isResearchFormatFollowup(currentText)) return null;
  let i = messages.length - 1;
  const last = messages[i];
  if (last?.role === "user" && typeof last.content === "string" && normalize(last.content) === normalize(currentText)) i--;
  if (messages[i]?.role !== "assistant") return null;
  const prior = messages[i - 1];
  if (prior?.role !== "user" || typeof prior.content !== "string" || prior.content.length > 450 || explicitlyNoPublicSearch(prior.content)) return null;

  const raw = prior.content.normalize("NFKC").trim();
  if (explicitlyNoPublicSearch(raw)) return null;
  const save = SAVE_CLAUSE.exec(raw);
  if (save && !DISK_DESTINATION.test(raw.slice(save.index))) return null;
  const publicTask = raw.slice(0, save?.index ?? raw.length).replace(/[,.!?;\s]+$/u, "");
  if (!publicTask || PRIOR_DISALLOWED.test(publicTask) || LOCAL_RESEARCH.test(publicTask) || /(?:^|[,.!?;]\s*)(?:запиши|сохрани|save|write)\s/iu.test(publicTask)) return null;
  const priorPlan = guardPublicSearchIntent([], publicTask.replace(/^(?:(?:привет|давай|пожалуйста|ну|бро)[\s,!:—-]+)*найти(?=\s)/iu, start => start.replace(/найти$/iu, "найди")));
  const query = priorPlan?.brief?.trim();
  return priorPlan?.lane === "web" && query ? { query } : null;
}

/** UI marker carries no data from the prior turn; server independently derives the topic. */
export function markResearchFollowup(history: readonly ChatRow[], currentText: string): boolean {
  if (history.at(-1)?.files?.length && history.at(-1)?.role === "user") return false;
  const end = history.at(-1)?.role === "user" ? history.length - 1 : history.length;
  const priorAssistant = history[end - 1];
  if (priorAssistant?.role !== "assistant" || priorAssistant.error || priorAssistant.stopped || priorAssistant.live || history[end - 2]?.files?.length) return false;
  return Boolean((priorAssistant.search?.status === "found" || priorAssistant.sources?.length) && resolveResearchFollowup(history, currentText));
}
