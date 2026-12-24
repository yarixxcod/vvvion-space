import { directDiskSave, readSemanticPlan, type SemanticPlan } from "./semantic-plan.ts";

type Turn = { role?: string; content?: unknown };
type SearchLane = "web" | "photo";

const UNSAFE = /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?\d[ -]?){9,}|[A-Za-z0-9_-]{36,}|bearer\s+\S|api[ _-]?(?:key|ключ)|password|парол[ьяюе]|токен|token\s*[:=]|secret\s*[:=]|private key|ИИН|банковск|номера?\s+карт|личн[а-яё]*\s+(?:адрес|данн|перепис)|мой\s+адрес|мо(?:й|его|ему|ём|ем|ю|ей|и|их)\s+(?:паспорт|удостоверен|переписк|сообщен|уч[её]тн|номер\s+телефон)|my\s+(?:passport|id\s+number|social\s+security|phone\s+number|private\s+messages|address))/iu;
const LOCAL = /(?:среди|внутри|на)\s+(?:мо(?:их|ём|ем|ей|и)\s+)?(?:сообщен|переписк|диске(?=$|[^\p{L}])|файл|заметк|почте|наш(?:ем|ей)\s+чате)|(?:in|inside|from)\s+(?:my|our)\s+(?:files?|drive|messages?|chat|account|notes|inbox)|\bMCP\b|(?:МСР|МЦП)(?=$|[\s.,!?])/iu;
const NO_WEB = /(?:^|[\s,.!?;—-])(?:не\s+(?:ищи|найди|гугли|проверяй|смотри|в\s+интернете|надо\s+искать|нужно\s+искать)|без\s+(?:интернет|веб|поиск|гугл|ссылок)|не\s+используй\s+(?:поиск|веб|интернет)|не\s+(?:надо|нужно)\s+(?:ничего\s+)?искать|ответь\s+из\s+памяти|don['’]t\s+(?:search|look up|google|browse)|do not\s+(?:search|look up|google|browse)|without\s+(?:search|browsing|the internet)|іздеме|интернетсіз)/iu;
const META = /(?:^|[\s,.!?;—-])(?:фраз[ауые]|формулировк[ауы]|команд[ауые]|цитат[ауые]|пример\s+запроса|текст\s+промпта|выражение|the phrase|the sentence|the words|example query|sample prompt)(?=$|[^\p{L}])/iu;
const IMAGE_WRITE = /(?:^|[.!?;]\s*|(?:\s+и|\s+затем)\s+)(?:пожалуйста,\s*)?(?:сгенерируй|генерируй|сгенерь|нарисуй|создай\s+(?:новую\s+)?(?:картин\p{L}*|изображен\p{L}*|иллюстрац\p{L}*)|generate|draw|create\s+(?:an?\s+)?(?:image|illustration)|сурет\s+сал)(?=$|[^\p{L}])/iu;
const PREFACE = /^(?:(?:привет|бро|ну|давай|пожалуйста|please|hey|can you|could you|would you|а|ал|өтінемін)[\s,!:—-]+)*/iu;
const HEAD = /^(?:най(?:ди(?:те)?|ти)|поищ(?:и(?:те)?|ем)|ищи(?:те)?|погугли(?:те)?|загугли(?:те)?|нагугли(?:те)?|посмотр(?:и(?:те)?|еть)|глянь(?:те)?|пробей(?:те)?|проверь(?:те)?|уточни(?:те)?|подбери(?:те)?|покажи(?:те)?|собери(?:те)?|look\s+up|check|find|search|google|browse|show|қара(?:шы|ңыз)?|тап(?:шы|шыңыз|ыңыз)?|ізде(?:ші|ңіз)?|тексер(?:ші|іңіз)?)(?=[\s,!?;:—-]|$)[\s,:—-]*/iu;
const WEB = /(?:^|[^\p{L}])(?:в\s+(?:интернет[ее]?|сети|гугле|яндексе)|онлайн|на\s+сайтах|по\s+(?:интернету|сайтам|источникам)|через\s+(?:веб|поиск|гугл)|веб[- ]поиск|гугл[аиуе]?|поищи\s+по\s+ссылкам|on(?:line| the web| the internet)|web search|on google|интернеттен|ғаламтордан|онлайн)(?=$|[^\p{L}])/iu;
const LIVE = /(?:^|[^\p{L}])(?:цен(?:а|у|е|ы|ой|ам|ник(?:и)?)(?=$|[^\p{L}])|сколько\s+стоит|стоимость|подешевле|где\s+(?:купить|найти|заказать|прода[её]тся|продают)|в\s+наличии|наличие|прода[её]тся|адреса\s+магазинов|актуальн\p{L}*\s+данн|свеж\p{L}*\s+(?:новост|данн|сводк)|официальн\p{L}*\s+(?:источник|информаци|документаци)|источник\p{L}*\s+(?:по|для)\s|погод\p{L}*\s+в\s|official\s+(?:sources?|data|documentation)|сегодняшн\p{L}*|расписание\s+(?:на|поезд|автобус)|курсы?\s+(?:валют|доллар|тенге)|прогноз\s+погод|pric(?:e|es|ing)(?=$|[^\p{L}])|in stock|availability|where to buy|latest news|current exchange rate|weather forecast|бағасы|бағасын|қанша тұрады|қайдан сатып|қоймада)/iu;
const IMAGE_SUBJECT = /^(?:(?:мне|нам|пожалуйста|сразу|реальн\p{L}*|настоящ\p{L}*|существующ\p{L}*|нормальн\p{L}*|ч[её]тк\p{L}*|хорош\p{L}*|готов\p{L}*|обычн\p{L}*|an?|me|us|please|real|existing|the|clear|actual|мені|маған|нақты)[\s,]+)*(?:фото|фотографи\p{L}*|фотк\p{L}*|сним(?:ок|к\p{L}+)|картинк\p{L}*|изображени\p{L}*|photo(?:graph)?s?|pictures?|images?|фотосурет\p{L}*|сурет\p{L}*)(?=$|[^\p{L}])/iu;
const PHOTO_VERB = /^(?:найди|найдите|поищи|поищите|ищи|погугли|загугли|подбери|find|search|google|look|ізде|тап)/iu;
const REAL_PHOTO = /(?:^|[^\p{L}])(?:фото|фотограф\p{L}*|фотк\p{L}*|снимок|photo\p{L}*|фотосурет\p{L}*)(?=$|[^\p{L}])/iu;
const IMPLICIT = /^(?:а\s+)?(?:сколько\s+(?:это\s+)?стоит|где\s+(?:это\s+)?(?:купить|заказать|прода[её]тся)|есть\s+ли\s+.+в\s+наличии|какая\s+(?:сейчас\s+)?цена|(?:what(?:'s| is) the|how much does .+ cost)|where (?:can i |to )buy|is .+ in stock|қанша тұрады|қайдан сатып)/iu;
const RETRY_SCOPE = /^(?:(?:мне|нам|пожалуйста|это|их|его|её|онлайн|в\s+(?:интернете|сети|гугле|яндексе)|на\s+сайтах|по\s+сайтам|через\s+(?:поиск|гугл)|on(?:line| the web| the internet)|on google|for me|it|them|please|again|интернеттен|ғаламтордан|тағы)[\s,.!?:—-]*)+$/iu;
const LOOKUP_VERB = /^(?:найди|найдите|найти|поищи|поищите|ищи|ищите|подбери|подберите|find|search|look up|ізде|іздеңіз|тап|табыңыз)$/iu;
const NON_WEB_SUBJECT = /^(?:это|его|её|ее|их|it|them|ответ|answer|ошибк\p{L}*|баг\p{L}*|опечатк\p{L}*|корни?|производн\p{L}*|решени\p{L}*|значени\p{L}*|сумм\p{L}*|подстрок\p{L}*|bug|error|mistake|root|solution)(?=$|[^\p{L}])|(?:^|[^\p{L}])(?:в\s+(?:этом|этих|привед[её]нном|прикрепл[её]нном)\s+(?:код|текст|файл|изображени|скрин)|в\s+коде|в\s+задаче|на\s+(?:скриншоте|картинке|фото)|in\s+(?:this|the|my)\s+(?:code|screenshot|image|text|file))(?=$|[^\p{L}])/iu;
const SAVE_TAIL = /(?:,\s*|\s*,?\s+(?:и|потом|затем|после этого|and then|then|and)\s+|[.!?;]\s*|\n+)(?:(?:пожалуйста|сразу)[,\s]+)*(?:сохрани(?:те)?|запиши(?:те)?|положи(?:те)?|закинь(?:те)?|занеси(?:те)?|выгрузи(?:те)?|записать|сохранить|save|write|put)(?=\s|$)[\s\S]{0,230}$/iu;
const DISK_DESTINATION = /(?:^|\s)(?:на\s+(?:(?:мой|личный|мега)\s+)?(?:диск(?:е)?|мегадиск(?:е)?)|в\s+(?:(?:мой|личный)\s+)?(?:мегадиск|диск)|(?:to|on)\s+(?:my\s+|the\s+)?(?:disk|drive)|дискке)(?=$|[^\p{L}])/iu;
const REFERENCE = /(?:^|[^\p{L}])(?:это|результат\p{L}*|найденное|список|эти\s+(?:данные|адреса|ссылки)|отдельным\s+файлом|those\s+results|that\s+list|results|it)(?=$|[^\p{L}])/iu;
const LEADING_FILLER = /^(?:(?:мне|нам|пожалуйста|для\s+меня|me|us|please|for me|маған)[\s,]+)*/iu;

// "С фирменным юмором найди…", "Бро, быстро найди…": how to answer may stand before what to do.
const MANNER = /^(?:(?:бро|брат(?:ан|ишка)?|друг|слушай|короче|быстр(?:о|енько)|срочно|коротко|кратко|подробно|честно|смешно|весело|чисто|только|теперь|тогда|ещё|еще|сначала|по[- ](?:быстрому|братски|дружески|простому|русски|честному|человечески)|как\s+(?:эксперт|профи|друг|местный|тренер|профессионал|специалист)|(?:с|со|без)\s+(?!помощью|уч[её]том|этого|сайта|моего|моей|моих|диска)(?:[\p{L}-]+\s+){0,2}?(?:юмор\p{L}*|шут\p{L}*|сарказм\p{L}*|ирони\p{L}*|матом|мат[ао]в?|душой|огоньком|стил\p{L}*|тон\p{L}*|эмодзи|смайл\p{L}*|вод[ыо]\p{L}*|воды|лишн\p{L}*(?:\s+слов)?|цензуры|примерами|в\s+(?:сво[её]м|тво[её]м|фирменном)\s+стиле)|в\s+(?:сво[её]м|тво[её]м|фирменном)\s+стиле)[\s,!:—-]+)+(?=(?:найди|поищи|погугли|загугли|подбери|find|search)(?:те)?(?=[\s,]))/iu;
const ANY_LOOKUP = /(?:^|[^\p{L}])(?:найди|поищи|погугли|загугли|подбери|посоветуй|порекомендуй|find|search|recommend|тауып\s+бер|іздеп\s+бер|кеңес\s+бер)(?:те)?(?=$|[^\p{L}])/iu;
const FRESH = /(?:^|[^\p{L}])(?:лучш\p{L}*|топ[- ]?\d*|рейтинг\p{L}*|отзыв\p{L}*|обзор\p{L}*|новост\p{L}*|расписани\p{L}*|адрес\p{L}*|график\p{L}*\s+работы|сейчас|сегодня|завтра|в\s+этом\s+году|последн\p{L}*\s+верси\p{L}*|актуальн\p{L}*|где\s+(?:можно|поесть|погулять|потренироваться|находится|посмотреть)|кто\s+(?:сейчас|теперь)|best|top\s*\d*|reviews?|news|latest|near\s+me|ең\s+жақсы|жаңалық\p{L}*|бүгін|қазір)(?=$|[^\p{L}])|(?:^|\D)202[5-9](?=$|\D)/iu;
const CODE = /[\x60]{3}|[{};]\s*(?:\n|$)|[\p{L}\w]\(\)|без\s+(?:доступа|сети)|(?:^|\s)(?:алгоритм\p{L}*|код|функци\p{L}*|скрипт\p{L}*|регулярк\p{L}*|sql|regex|typescript|python|javascript|css)(?=$|[^\p{L}])/iu;

/** The answer probably depends on facts outside the model. Only then a plain reply gets search as a tool. */
export function wantsFreshFacts(text: string): boolean {
  if (!safe(text) || CODE.test(text)) return false;
  const ask = normalized(text);
  const lookup = ANY_LOOKUP.exec(ask);
  if (lookup) return !NON_WEB_SUBJECT.test(ask.slice(lookup.index + lookup[0].length).trim().replace(LEADING_FILLER, "")) && !NON_WEB_SUBJECT.test(ask.slice(0, lookup.index));
  return LIVE.test(ask) || (FRESH.test(ask) && (ask.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 2);
}

/** What to type into a search engine for such a request. */
export function searchBrief(text: string): string {
  const ask = normalized(text);
  const lookup = ANY_LOOKUP.exec(ask);
  const rest = lookup ? ask.slice(lookup.index + lookup[0].length).trim().replace(LEADING_FILLER, "") : ask.replace(PREFACE, "");
  return (rest.length >= 3 ? rest : ask).replace(/[.!?]+$/u, "").slice(0, 180);
}

export function explicitlyNoPublicSearch(text: string) { return NO_WEB.test(text); }

function normalized(text: string) { return text.replace(/\s+/g, " ").trim(); }
function safe(raw: string) {
  return raw.length <= 1_000 &&
    !/^\s*["'«“„>]|<\w+[\s>]|(?:^|\n)\s*(?:system|assistant|tool|user)\s*:|(?:^|\n)\s*[-*]\s|(?:^|\n).{0,6}[\x60~]{3}/iu.test(raw) &&
    !UNSAFE.test(raw) && !LOCAL.test(raw) && !NO_WEB.test(raw) && !META.test(raw) && !IMAGE_WRITE.test(raw);
}
function classify(raw: string): { lane: SearchLane; brief?: string } | null {
  if (!safe(raw)) return null;
  const text = normalized(raw).replace(PREFACE, "").replace(MANNER, "");
  const matched = HEAD.exec(text);
  if (matched) {
    const subject = text.slice(matched[0].length).trim();
    if (subject && IMAGE_SUBJECT.test(subject) && (PHOTO_VERB.test(matched[0]) || WEB.test(subject) || REAL_PHOTO.test(subject))) {
      if (/^(?:фото|фотку|картинку|изображение|photo|picture|image|сурет)[.!?]*$/iu.test(subject.replace(LEADING_FILLER, ""))) return null;
      return { lane: "photo", brief: subject.replace(LEADING_FILLER, "").slice(0, 180) };
    }
    if (WEB.test(text) || LIVE.test(subject) || /^(?:(?:по|за|на)?гугли|google)(?=[\s,!?;:—-]|$)/iu.test(matched[0])) {
      if (!subject || RETRY_SCOPE.test(subject)) return { lane: "web" };
      return { lane: "web", brief: subject.replace(LEADING_FILLER, "").slice(0, 180) };
    }
    const topic = subject.replace(LEADING_FILLER, "");
    if (LOOKUP_VERB.test(matched[0].replace(/[\s,:—-]+$/u, "")) && !NON_WEB_SUBJECT.test(topic) &&
        (topic.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 2) {
      return { lane: "web", brief: topic.slice(0, 180) };
    }
  }
  if (text.length >= 12 && IMPLICIT.test(text) && LIVE.test(text)) return { lane: "web", brief: text.slice(0, 180) };
  return null;
}

/** Only concrete requests to open or inspect one supplied HTTPS URL. */
export function directPublicPage(request: string, privateInput: boolean): SemanticPlan | null {
  if (privateInput || NO_WEB.test(request)) return null;
  const task = request.trim();
  const address = "(https://[^\\s<>\\x22\\x60]+?)[.!]?$";
  const page = new RegExp(String.raw`^(?:(?:пожалуйста|please)[\s,]+)?(?:открой(?:те)?(?:\s+и\s+прочитай(?:те)?)?|прочитай(?:те)?|посмотри(?:те)?|проверь(?:те)?|проанализируй(?:те)?|перескажи(?:те)?|open|read|summarize|inspect|аш(?:ыңыз)?|оқы(?:ңыз)?)(?:\s+(?:сайт|ссылку|страницу|the\s+page))?[\s:]+` + address, "iu").exec(task);
  const photo = page ? null : new RegExp(String.raw`^(?:(?:пожалуйста|please)[\s,]+)?(?:найди|покажи|пришли|прикрепи|скачай|find|show|attach)\s+(?:мне\s+)?(?:фото|фотку|картинку|изображение|photo|image)(?:\s+(?:по ссылке|с сайта|from))?[\s:]+` + address, "iu").exec(task);
  const url = page?.[1] ?? photo?.[1];
  if (!url) return null;
  const plan = readSemanticPlan(JSON.stringify({ lane: photo ? "photo" : "web", url }), task);
  return plan.url ? plan : null;
}

/** High-precision local path for public lookups. No network or side effects. */
export function guardPublicSearchIntent(
  history: readonly Turn[], request: string, { privateInput = false }: { privateInput?: boolean } = {},
): SemanticPlan | null {
  if (privateInput) return null;
  const current = classify(request);
  if (!current) return null;
  if (current.brief) return { lane: current.lane, brief: current.brief, target: "" };
  let last = history.length - 1;
  while (last >= 0 && history[last].role !== "user") last--;
  const lastContent = history[last]?.content;
  const prior = (typeof lastContent === "string" && normalized(lastContent) === normalized(request) ? history.slice(0, last) : history)
    .filter(turn => turn.role === "user").slice(-3).reverse();
  for (const turn of prior) {
    if (typeof turn.content !== "string" || !safe(turn.content)) break;
    const action = classify(turn.content);
    if (!action) break;
    if (action.brief) return { lane: action.lane, brief: action.brief, target: "" };
  }
  return null;
}


/** A public lookup and a Disk write are separate duties in the same request. */
export function directResearchSave(history: readonly Turn[], request: string, disk = directDiskSave(request)): SemanticPlan | null {
  if (request.length > 1_000 || /^\s*["'«“„>]/u.test(request) || /[`<>]/u.test(request) || META.test(request)) return null;
  const save = SAVE_TAIL.exec(request);
  const authorized = readSemanticPlan(JSON.stringify({ lane: "disk_write", authorization: request }), request).lane === "disk_write";
  if (save && authorized && (DISK_DESTINATION.test(save[0]) || /(?:^|\s)в\s+(?:(?:отдельный|текстовый)\s+)?(?:markdown[- ]?)?файл(?=$|[^\p{L}])/iu.test(save[0]))) {
    const wanted = request.slice(0, save.index).trim();
    const lookup = classify(wanted.replace(/^(?:собери|collect)\s+(?:список\s+|a list of\s+)?/iu, "найди "));
    const page = directPublicPage(wanted, false);
    // Re-evaluate the public portion without the storage clause, and the
    // storage portion without forwarding it to a search provider.
    if (lookup?.lane === "web" && lookup.brief) return { lane: "disk_write", target: "file", brief: lookup.brief, research: true };
    if (page?.lane === "web" && page.url) return { lane: "disk_write", target: "file", brief: "", url: page.url, research: true };
  }
  if (!disk || (!REFERENCE.test(request) && !/^(?:ну\s+|теперь\s+)?(?:сохрани|запиши|положи|закинь)\s+(?:мне\s+)?на\s+(?:мой\s+)?(?:мегадиск|диск)[.!?]?$/iu.test(request.trim()))) return null;
  const last = history.filter(turn => turn.role === "user").at(-2);
  if (typeof last?.content !== "string") return null;
  const lookup = classify(last.content);
  const page = directPublicPage(last.content, false);
  if (lookup?.lane === "web" && lookup.brief) return { ...disk, brief: lookup.brief, research: true };
  if (page?.lane === "web" && page.url) return { ...disk, url: page.url, research: true };
  return null;
}
