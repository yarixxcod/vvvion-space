import type { Provider } from "@/lib/ai/types";
import type { Lang } from "@/lib/i18n";
import { stickerChatTitle } from "@/lib/stickers";

export const BUILTIN_ID = "yaronetic";
export const DB_NAME = "yaronetic-ai";
export const PREF_THEME = "yaronetic.theme";
export const PREF_FACE = "yaronetic.face";
export const PREF_SEARCH = "yaronetic.searchEngine";
export const PREF_REASON = "yaronetic.reasoning";
export const PREF_PROVIDER = "yaronetic.activeProviderId";
export const PREF_NAME = "yaronetic.displayName";
export const PREF_CHAT = "yaronetic.activeChatId";
export const PREF_CHAT_OWNER = "yaronetic.chatOwner";

export const BUILTIN_MODELS = ["grok-4.5", "grok-4.6", "grok-4.7", "grok-4.3"];

export const DEFAULT_NAME = "vvvion.space";

export const SUGGESTIONS = [
  { title: "Презентация за минуту", prompt: "Сделай презентацию из 8 слайдов про мой проект. Сначала спроси, о чём он." },
  { title: "Резюме в Word", prompt: "Составь резюме в Word. Сначала задай мне пять вопросов об опыте." },
  { title: "Бюджет на месяц", prompt: "Сделай таблицу Excel для домашнего бюджета: категории, суммы и итоги." },
  { title: "Картинка", prompt: "Нарисуй уютную зимнюю кофейню в горах." },
  { title: "План выходных", prompt: "Найди, чем заняться в моём городе в эти выходные. Сначала спроси, какой это город." },
  { title: "Фото документа", prompt: "Я прикреплю фото документа. Объясни простыми словами, что в нём написано." },
  { title: "Письмо без нервов", prompt: "Помоги написать вежливое письмо с жалобой на магазин. Сначала спроси, что случилось." },
  { title: "Ужин из того, что есть", prompt: "Предложи три ужина на 30 минут. Сначала спроси, что есть в холодильнике." },
] as const;

const SUGGESTIONS_EN = [
  { title: "Slides in a minute", prompt: "Make an 8-slide presentation about my project. First ask me what it is about." },
  { title: "Résumé in Word", prompt: "Write my résumé in Word. First ask me five questions about my experience." },
  { title: "Monthly budget", prompt: "Make an Excel sheet for a home budget: categories, amounts and totals." },
  { title: "A picture", prompt: "Draw a cosy winter café in the mountains." },
  { title: "Weekend plan", prompt: "Find something to do in my city this weekend. First ask which city it is." },
  { title: "Photo of a document", prompt: "I will attach a photo of a document. Explain in plain words what it says." },
  { title: "A calm letter", prompt: "Help me write a polite complaint to a shop. First ask what happened." },
  { title: "Dinner from what is there", prompt: "Suggest three dinners that take 30 minutes. First ask what is in the fridge." },
] as const;

const SUGGESTIONS_KK = [
  { title: "Бір минутта презентация", prompt: "Жобам туралы 8 слайдтан тұратын презентация жаса. Алдымен оның не туралы екенін сұра." },
  { title: "Word түйіндемесі", prompt: "Word форматында түйіндеме жаса. Алдымен тәжірибем туралы бес сұрақ қой." },
  { title: "Айлық бюджет", prompt: "Үй бюджетіне арналған Excel кестесін жаса: санаттар, сомалар және қорытынды." },
  { title: "Сурет", prompt: "Таудағы жайлы қысқы кофехананың суретін сал." },
  { title: "Демалыс жоспары", prompt: "Осы демалыста қаламда не істеуге болатынын тап. Алдымен қай қала екенін сұра." },
  { title: "Құжаттың фотосы", prompt: "Құжаттың фотосын тіркеймін. Онда не жазылғанын қарапайым сөзбен түсіндір." },
  { title: "Сабырлы хат", prompt: "Дүкенге сыпайы шағым хат жазуға көмектес. Алдымен не болғанын сұра." },
  { title: "Бар өнімнен кешкі ас", prompt: "30 минутта дайындалатын үш кешкі ас ұсын. Алдымен тоңазытқышта не барын сұра." },
] as const;

export function suggestionsFor(lang: Lang): readonly { title: string; prompt: string }[] {
  if (lang === "en") return SUGGESTIONS_EN;
  if (lang === "kk") return SUGGESTIONS_KK;
  return SUGGESTIONS;
}

export function builtinProvider(): Provider {
  return {
    id: BUILTIN_ID,
    name: "vvvion.space",
    kind: "builtin",
    baseUrl: "https://api.x.ai/v1",
    apiKey: "",
    extraHeaders: [],
    chatPath: "/chat/completions",
    models: [...BUILTIN_MODELS],
    model: "grok-4.5",
    systemPrompt:
      "Ты vvvion.space. Отвечай на языке пользователя. Код и таблицы оформляй в Markdown. Формулы пиши в TeX: короткие в $...$, отдельные строкой в $$...$$. Рецепты и инструкции пиши списком Markdown, без тегов Sequence и Step. Не выдумывай факты и источники.",
    temperature: 0.7,
    maxTokens: 8192,
  };
}

export function blankProvider(): Provider {
  return {
    id: crypto.randomUUID(),
    name: "Своё подключение",
    kind: "custom",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    extraHeaders: [],
    chatPath: "/chat/completions",
    models: [],
    model: "",
    imageModel: "dall-e-3",
    systemPrompt: "",
    temperature: 0.7,
    maxTokens: 1200,
  };
}

export function makeTitle(text: string): string {
  const sticker = stickerChatTitle(text);
  if (sticker) return sticker;
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Новый диалог";
  return clean.length > 48 ? `${clean.slice(0, 48).trimEnd()}…` : clean;
}

export function showChatTitle(title: string): string {
  return stickerChatTitle(title) ?? title;
}

export const PREF_SCENARIO = "yaronetic.scenario";
