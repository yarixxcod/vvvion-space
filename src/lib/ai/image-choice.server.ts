import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Q_LANG } from "./question.ts";
import { readSemanticPlan, type SemanticPlan } from "./semantic-plan.ts";

type ImageModel = { name: string; displayName: string };
type Turn = { role: string; content: unknown };
type Pick = { id: string; label: string };
type Scope = { actor: string; chat: string };
type Copy = { title: string; subtitle: string; cancel: string };
export type ImageSelection = { kind: "chosen"; id: string; prompt: string } | { kind: "cancelled" | "expired" };

const previewKey = randomBytes(32);
const label = (text: string) => text.replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, " ").replace(/[<>`]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
const folds = (value: string) => value.normalize("NFKC").trim().toLowerCase();
const MAX_AGE = 20 * 60_000;

function sign(scope: Scope, original: string, brief: string, issued: number, picks: Pick[]) {
  const key = process.env.BETTER_AUTH_SECRET?.trim() || previewKey;
  return createHmac("sha256", key).update(JSON.stringify(["vvvion-image-pick-v1", scope.actor, scope.chat, original, brief, issued, picks])).digest();
}

export function quickImageIntent(original: string, privateInput: boolean): SemanticPlan | null {
  const query = original.normalize("NFKC").trim();
  if (/^["'«“`]|\b(?:example|translate|rewrite)\b|(?:^|\s)(?:пример\s+фразы|переведи|как\s+(?:попросить|сгенерировать)|промпт\s+для)/iu.test(query)) return null;
  const start = /^(?:(?:привет|бро|пожалуйста|давай|можешь|можно|а\s+можешь|please|can\s+you|could\s+you|өтінемін)[\s,]+)*(?:сген(?:ерируй|ь|им)|генерируй|нарисуй|рисуй|изобрази|generate|draw|render|сал(?:шы)?|сурет\s+сал)(?=\s|[,!:]|$)/iu;
  const make = /^(?:(?:пожалуйста|бро|давай|можешь|please|can\s+you)[\s,]+)*(?:сделай|создай|сотвор(и|и-ка)|create|make|жаса)(?:\s+(?:мне|нам|my|a|an|the|мені|бір)){0,3}\s+(?:иллюстрац|картин|изображ|фотограф|фотк|фото\b|постер|арт\b|image\b|illustration\b|picture\b|photo\b|poster\b|сурет)/iu;
  const verb = start.exec(query)?.[0];
  if (!verb && !make.test(query)) return null;
  if (verb) {
    const subject = query.slice(verb.length).trim();
    // A reference such as "нарисуй её в синем" needs the conversation.
    if (!subject || /^(?:(?:мне|нам|me|us)\s+)?(?:это|его|её|ее|их|такую|такой|такое|такого|it|that|them|the same|схем\p{L}*|таблиц\p{L}*|график\p{L}*|diagram|chart|table)(?=$|[^\p{L}])/iu.test(subject)) return null;
    if (/\b(?:draw\s+(?:a\s+)?conclusion|render\s+(?:html|markdown|pdf))\b/i.test(query)) return null;
    if (/(?:сген(?:ерируй|ь|им)|генерируй|generate|render)$/iu.test(verb) &&
      !/^(?:(?:мне|нам|пожалуйста|a|an|the|me)\s+){0,4}(?:картин|изображ|фотограф|фотк|фото(?=$|[^\p{L}])|эскиз|постер|иллюстрац|image\b|picture\b|poster\b|photo\b|illustration\b)/iu.test(subject)) return null;
  }
  if (/^(?:давай\s+)?(?:сген(?:им|ерируй)|нарисуй|сделай|создай|draw|generate|make|create)\s+(?:(?:мне|a|an|the)\s+)?(?:картинку|изображение|фотку|фото|image|picture|photo)[.!?\s]*$/iu.test(query)) return null;
  if (/^(?:сделай|make)(?=$|[^\p{L}])/iu.test(query) && /(?:из\s+интернета|реальн(?:ое|ую)\s+фото|from\s+the\s+web)/iu.test(query)) return null;
  const plan = readSemanticPlan(JSON.stringify({ lane: "image", brief: original, authorization: original }), original, { privateInput });
  return plan.lane === "image" ? plan : null;
}

export function makeImageQuestion(scope: Scope, original: string, models: ImageModel[], copy: Copy, preferred = "", now = Date.now(), plannedBrief = "") {
  const ranked = models.slice().sort((a, b) => Number(b.name === preferred) - Number(a.name === preferred));
  const picks: Pick[] = [];
  for (const row of ranked) {
    if (!/^[A-Za-z0-9._:/-]+$/.test(row.name) || row.name.length > 200 || picks.some(p => p.id === row.name)) continue;
    let title = label(row.displayName || row.name);
    if (!title || folds(title) === folds(copy.cancel) || picks.some(p => folds(p.label) === folds(title))) title = label(row.name);
    if (!title || folds(title) === folds(copy.cancel) || picks.some(p => folds(p.label) === folds(title))) continue;
    picks.push({ id: row.name, label: title });
    if (picks.length === 7) break;
  }
  if (!picks.length) return "";
  picks.push({ id: "", label: copy.cancel });
  const brief = plannedBrief === original ? "" : plannedBrief.slice(0, 900).replace(/[\x60]/g, "'");
  const imagePick = { issued: now, picks, brief, mac: sign(scope, original, brief, now, picks).toString("base64url") };
  const block = { v: 1, imagePick, steps: [{ id: "image_model", title: copy.title, subtitle: copy.subtitle, type: "single",
    options: picks.map((pick, i) => ({ id: `model_${i}`, label: pick.label })) }] };
  return "\n\n```" + Q_LANG + "\n" + JSON.stringify(block) + "\n```";
}

export function readImageQuestion(scope: Scope, turns: Turn[], now = Date.now()): ImageSelection | null {
  const [original, answer, current] = turns.slice(-3);
  if (original?.role !== "user" || answer?.role !== "assistant" || current?.role !== "user" ||
      typeof original.content !== "string" || typeof answer.content !== "string" || typeof current.content !== "string") return null;
  const raw = /```vvvion-question\s*\n([^\x60]{1,6000})\n```/.exec(answer.content)?.[1];
  if (!raw) return null;
  try {
    const data = (JSON.parse(raw) as { imagePick?: { issued: number; picks: Pick[]; brief: string; mac: string } }).imagePick;
    const prompt = original.content.trim();
    if (!data || typeof data.brief !== "string" || data.brief.length > 900 || !prompt || prompt.length > 4000 || !Number.isSafeInteger(data.issued) || !Array.isArray(data.picks) || data.picks.length < 2 || data.picks.length > 8 ||
      !data.picks.every(p => p && typeof p.id === "string" && p.id.length <= 200 && typeof p.label === "string" && p.label.length <= 60) ||
      !/^[\w-]{43}$/.test(data.mac)) return null;
    const tag = Buffer.from(data.mac, "base64url");
    if (tag.length !== 32 || !timingSafeEqual(tag, sign(scope, prompt, data.brief, data.issued, data.picks))) return null;
    const selection = data.picks.find(p => folds(p.label) === folds(current.content as string));
    if (!selection) return null;
    if (now < data.issued || now - data.issued > MAX_AGE) return { kind: "expired" };
    if (!selection.id) return { kind: "cancelled" };
    return { kind: "chosen", id: selection.id, prompt: data.brief ? prompt + "\nContextual visual subject: " + data.brief : prompt };
  } catch { return null; }
}

export function privateImageBrief(original: string, enhancement: string) {
  // The original controls subject and constraints. The model's addition can only
  // be a short visual direction, not a new task, tool instruction or provider.
  const polish = enhancement.trim().replace(/^\x60\x60\x60(?:text)?\s*|\s*\x60\x60\x60$/gi, "");
  const usable = polish.length >= 12 && polish.length <= 900 && !/https?:\/\/|[<>{}]|Bearer\s|token\s*[:=]|secret\s*[:=]|password\s*[:=]|[\w.+-]+@[\w.-]+\.[a-z]{2,}|[A-Za-z0-9_-]{36,}/iu.test(polish);
  const optional = usable ? polish : "Use clear composition, appropriate lighting, faithful subject details, and avoid unsolicited text or branding.";
  return `Render one image according to the user's original brief. Preserve its subject, wording, explicit constraints and omissions. Original brief: ${JSON.stringify(original.slice(0, 1400))}. Optional visual direction (only if consistent with that brief): ${optional}`;
}
