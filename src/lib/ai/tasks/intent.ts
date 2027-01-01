import { explicitlyNoPublicSearch } from "../search-intent-guard.ts";

const edge = String.raw`(?=$|[^\p{L}\p{N}])`;
const start = String.raw`(?:^|[^\p{L}\p{N}])`;
const re = (body: string, flags = "iu") => new RegExp(body, flags);

const QUOTED = /^\s*["'«“„>]|(?:^|\n).{0,6}[\x60~]{3}|(?:^|[\s,.!?;—-])(?:фраз[ауые]|формулировк[ауы]|цитат[ауые]|пример\s+(?:запроса|промпта)|the phrase|sample prompt)(?=$|[^\p{L}])/iu;
const DECLINED = /(?:^|[^\p{L}])(?:не\s+(?:надо|нужно|запускай|ищи|рисуй|сохраняй|создавай|делай)|без\s+(?:агента|файлов|картин\p{L}*)|don['’]t|do\s+not|without)(?=$|[^\p{L}])/iu;
const ABOUT = /^(?:а\s+)?(?:что\s+(?:такое|умеет|значит)|как\s+(?:работает|устроен|включить|сделать|создать|написать|оформить|открыть|вставить|конвертировать)|почему|зачем|чем\s+отлича\p{L}*|расскажи|объясни|what\s+is|how\s+(?:do|does|to|can)|why)(?=$|[^\p{L}])/iu;
const EXPLICIT = /(?:^|[^\p{L}])(?:(?:поработай|действуй|сделай|выполни|работай|реши|изучи)\p{L}*\s+(?:это\s+)?(?:как|в\s+режиме|в\s+роли)\s+агент\p{L}*|(?:запусти|подключи|включи)\s+агента|(?:сделай|выполни|изучи|собери|подготовь|найди|поработай)\p{L}*\s[^.!?\n]{0,200}?\s?в\s+фоне|проведи\s+(?:[\p{L}-]+\s+){0,2}исследование|(?:глубокое|полное|большое|подробное)\s+исследование|deep\s+research|in\s+the\s+background|(?:work|act)\s+as\s+an\s+agent|агент\s+ретінде|фонда\s+(?:орында|жаса))(?=$|[^\p{L}])/iu;
const ADDRESSED = /^(?:эй[\s,]+)?агент\s*[,:—-]\s*\S/iu;

const LOOKUP = /(?:^|[^\p{L}])(?:найди|поищи|сравни|изучи|исследуй|проанализируй|подбери|собери\s+(?:данные|информаци\p{L}*|список|цены|варианты|отзывы|источники)|find|compare|research|тап|салыстыр)(?:те)?(?=$|[^\p{L}])/iu;
const DRAW = /(?:^|[^\p{L}])(?:нарисуй|сгенерируй|сделай|создай|draw|generate|create)(?:те)?\s+(?:(?!и\s)[\p{L}-]+\s+){0,4}?(?:облож\p{L}*|картин\p{L}*|изображени\p{L}*|иллюстраци\p{L}*|баннер\p{L}*|логотип\p{L}*|cover|image|picture|illustration)|(?:^|[^\p{L}])нарисуй(?:те)?(?=$|[^\p{L}])/iu;
const BUILT = String.raw`(?:сайт\p{L}*|страниц\p{L}*|лендинг\p{L}*|отч[её]т\p{L}*|таблиц\p{L}*|документ\p{L}*|гайд\p{L}*|website|page|report|table)`;
const BUILD_VERB = String.raw`(?:сделай|создай|собери|напиши|подготовь|оформи|сверстай|build|make|create|write)(?:те)?`;
/** In either order: "сделай отчёт" and "отчёт сделай". */
const BUILD = re(String.raw`${start}(?:${BUILD_VERB}\s+(?:(?!и\s)[\p{L}-]+\s+){0,4}?${BUILT}|${BUILT}\s+(?:(?!и\s)[\p{L}-]+\s+){0,2}?${BUILD_VERB})${edge}`);
const SAVE = /(?:^|[^\p{L}])(?:сохрани|запиши|положи|закинь|save)(?:те)?(?=$|[^\p{L}])/iu;
const CALENDAR = /(?:^|[^\p{L}])(?:добавь|запиши|поставь|внеси|add)(?:те)?\s[^.!?\n]{0,80}?(?:в\s+календар\p{L}*|to\s+(?:my\s+|the\s+)?calendar|күнтізбе\p{L}*)/iu;

/** A finished file by any of its names. A bare English "word" is too common to be one. */
const FILE = String.raw`(?<![\p{L}\p{N}.\/_-])(?:презентаци\p{L}*|презентация\p{L}*|презент(?:уху|уха|ухи|ос)|през[ауы]|слайд\p{L}*|пдф(?:к\p{L}+)?|pdfs?|docx?|pptx?|xlsx?|ворд\p{L}*|вордовск\p{L}*|эксел\p{L}*|powerpoint|excel|spreadsheets?|presentations?|pitch\s?deck|slide\s?deck|slides|deck|(?:ms|microsoft|в|и|in|to|and|as)\s+word(?=$|[\s,.!?]*$|\s+(?:и|and|файл|format|doc))|word(?=[\s-]+(?:файл|документ|file|doc)))(?![\p{L}\p{N}])`;
const MAKE = re(String.raw`${start}(?:сдела(?:й|йте|ть|ешь|ем)|созда(?:й|йте|ть|шь)|собер(?:и|ите|ёшь|ешь)|собрать|напиш(?:и|ите|ешь)|написать|подготов(?:ь|ьте|ить)|оформ(?:и|ите|ить)|сверста(?:й|йте|ть)|сгенерир(?:уй|уйте|овать)|состав(?:ь|ьте|ить)|переделай(?:те)?|преврат(?:и|ите|ить)|перевед(?:и|ите)|перевести|экспортир(?:уй|уйте|овать)|конвертир(?:уй|уйте|овать)|сохран(?:и|ите|ить)|выгруз(?:и|ите|ить)|упаку(?:й|йте)|выда(?:й|йте|ть)|да(?:й|йте)|скин(?:ь|ьте)|пришл(?:и|ите)|отправ(?:ь|ьте)|верн(?:и|ите)|нарису(?:й|йте)|нуж(?:ен|н\p{L}*)|надо|хочу|хотел\p{L}*|требуется|необходим\p{L}*|жду|жаса\p{L}*|дайында\p{L}*|құрастыр\p{L}*|керек|build|make|create|write|prepare|generate|convert|export|turn|need|want|give|send|save)${edge}`);
/** "…, и презентацию с тарифами": the verb belongs to another part of the sentence. */
const ALSO = re(String.raw`(?:,|\s(?:и|а\s+также|плюс|потом|затем|and|plus|then|және)|\+)\s+(?:(?:на\s+выходе|в\s+(?:виде|формате)|ещё|сразу|потом|красив\p{L}*|готов\p{L}*|a|an|the)\s+){0,3}${FILE}`);
const AS_FILE = re(String.raw`${start}(?:в\s+(?:виде|формате|форме)|на\s+выходе|результат\p{L}*|итог\p{L}*|in\s+the\s+form\s+of|as\s+an?)\s+(?:[\p{L}-]+\s+){0,3}?${FILE}`);
/** Files the person already has or wants to find: they are material, not a result. */
const SOURCE = re(String.raw`${start}(?:(?:(?:из|по|со?|об?|от|про|на\s+основе|from|about)\s+|(?:эт(?:от|у|ой|ого|ому|и|их|им|ом)|мо(?:й|ю|ей|его|и|[её]м)|данн\p{L}*|прикрепл\p{L}*|прислан\p{L}*|this|my|attached)\s+)+|(?:найди|найдите|найти|поищи|скачай|скачать|открой|прочитай|прочти|прочитать|посмотри|проверь|перескажи|разбери|изучи|проанализируй|оцени|удали|покажи|купи|find|read|open|check|summari[sz]e|review|download|delete)(?:те)?\s+(?:(?:мне|нам|пожалуйста|me|the|a|an|this|my)\s+)*(?:(?!и\s|в\s)[\p{L}-]+\s+){0,2}?)(?!(?:в|и|in|to|and|as)\s)${FILE}`, "giu");
const NO_FILE = re(String.raw`${start}(?:не\s+(?:надо|нужн\p{L}*|делай|создавай|сохраняй|собирай|превращай|хочу)|без|don['’]t\s+(?:make|create|need|want)|do\s+not\s+(?:make|create)|without)\s+(?:[\p{L}-]+\s+){0,2}?${FILE}`);
/** Code or a formula that only mentions a file type. */
const CODE_FIRST = re(String.raw`${start}(?:сделай|создай|собери|напиши|подготовь|сгенерируй|составь|дай|нужн\p{L}*|хочу|build|make|create|write|generate|give)(?:те)?\s+(?:(?!и\s)[\p{L}-]+\s+){0,3}?(?:скрипт\p{L}*|код|кода|функци\p{L}*|программ[ауы]|приложени\p{L}*|бот[а]?|библиотек\p{L}*|регуляр\p{L}*|формул\p{L}*|макрос\p{L}*|парсер\p{L}*|эндпоинт\p{L}*|script|code|function|program|bot|app|parser|formula|macro|endpoint|docker)${edge}|${start}(?:на|in|using)\s+(?:python|питон\p{L}*|javascript|typescript|js|node|php|golang|go|rust|java|c#|c\+\+)${edge}`);
const COMMAND = re(String.raw`(?:,|[.;]|\s(?:и|затем|потом|после\s+этого|and|then))\s+(?:сделай|создай|собери|напиши|подготовь|оформи|сгенерируй|составь|сохрани|make|create|build|prepare|generate)(?:те)?${edge}`);
const FOLLOW = re(String.raw`^(?:(?:а|и|теперь|ещё|еще|давай|то\s+же|то\s+же\s+самое|это(?:\s+же)?|всё\s+это|ещё\s+раз|now|same|also|можно|пожалуйста|енді)[\s,]+)*(?:в(?:\s+(?:формате|виде|файле?))?|файлом|as|in|to)\s+(?:an?\s+|одн\p{L}*\s+)?${FILE}[\s\S]{0,60}$`);
const HAS_FILE = re(FILE);

/** The person wants a finished presentation, PDF, Word or Excel file, whatever the order of the words. */
export function wantsDocument(text: string): boolean {
  const ask = text.trim();
  if (ask.length < 5 || ask.length > 6_000 || !HAS_FILE.test(ask) || QUOTED.test(ask) || CODE_FIRST.test(ask) || NO_FILE.test(ask)) return false;
  if (ABOUT.test(ask) && !COMMAND.test(ask)) return false;
  if (ask.length <= 90 && FOLLOW.test(ask)) return true;
  // What is left after the files the person only refers to.
  const rest = ask.replace(SOURCE, " ");
  return HAS_FILE.test(rest) && (MAKE.test(rest) || ALSO.test(rest) || AS_FILE.test(rest));
}

const MOMENT = String.raw`(?:завтра|послезавтра|сегодня|ежедневно|еженедельно|кажд(?:ый|ую|ое)\s+\p{L}+|по\s+(?:понедельник|вторник|сред|четверг|пятниц|суббот|воскресень|будн|выходн)\p{L}*|(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)\p{L}*|every\s+day|daily|утром|дн[её]м|вечером|ночью|через\s+\S+|в\s+(?:\d{1,2}(?:[:.]\d{2})?|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье|полдень|час|обед)|\d{1,2}\s+(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)\p{L}*|\d{1,2}[.:]\d{2}|tomorrow|tonight|today|at\s+\d|in\s+\d+\s+(?:min|hour|day)\p{L}*|on\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day|ертең|бүгін)`;
const POLITE = String.raw`^(?:(?:привет|пожалуйста|а|и|слушай|давай|можешь|please|can\s+you|could\s+you|өтінемін)[\s,]+)*`;
const REMIND = re(POLITE + String.raw`(?:напомни(?:те|ть)?|поставь(?:те)?\s+(?:мне\s+)?напоминани\p{L}*|remind\s+me|set\s+(?:a\s+|me\s+a\s+)?reminder|еске\s+сал\p{L}*)${edge}[\s\S]{0,300}?(?<![\p{L}\p{N}])${MOMENT}${edge}`);
const TO_CALENDAR = re(POLITE + String.raw`(?:добавь|запиши|поставь|внеси|занеси|создай|удали|убери|перенеси|add|put|delete|remove)(?:те)?\s[^\n]{0,160}?(?:(?:в|из)\s+(?:мо[йё]\s+|моего\s+)?календар\p{L}*|(?:to|in|from)\s+(?:my\s+|the\s+)?calendar|күнтізбе\p{L}*)${edge}`);
/** "Февраль, ежедневно, 13:00, просто напоминание": the word stands without a verb, the time makes it an order. */
const REMINDER = re(String.raw`${start}(?:напоминани[ея]|напоминалк[ауи]|reminder|ескерту)${edge}`), WHEN = re(String.raw`(?<![\p{L}\p{N}])${MOMENT}${edge}`);
/** "Поставь будильник на 7", "разбуди меня в 6:30", "таймер на 10 минут". */
const ALARM = re(POLITE + String.raw`(?:(?:поставь|заведи|включи|выключи|отключи|удали|убери|измени|перенеси|перестав\p{L}*|останови|запусти|засеки|set|start|stop|cancel|turn\s+(?:on|off)|қой)(?:те)?\s[^\n]{0,80}?(?:будильник\p{L}*|таймер\p{L}*|alarm\p{L}*|timer\p{L}*|оятқыш\p{L}*)|(?:раз)?буди(?:те|ть)?\s[^\n]{0,60}?\d|wake\s+me\s[^\n]{0,60}?\d|засеки(?:те)?\s[^\n]{0,40}?\d|(?:будильник|таймер|alarm|timer)\s+(?:на|в|for|at)\s+\S)[\s\S]{0,300}$`);
/** A plain order about the calendar. It needs no router model: a form asks the person before anything changes. */
export function directAct(text: string): boolean {
  const ask = text.trim();
  return ask.length >= 8 && ask.length <= 2_000 && !QUOTED.test(ask) && !ABOUT.test(ask) && !DECLINED.test(ask) && (REMIND.test(ask) || (ALARM.test(ask) && !ask.includes("?")) || TO_CALENDAR.test(ask) || (ask.length <= 300 && !ask.includes("?") && REMINDER.test(ask) && WHEN.test(ask)));
}

/** A request that plainly needs several different kinds of work, or names the agent itself. Doubtful ones go to the planner. */
export function directAgentTask(text: string): boolean {
  const ask = text.trim();
  if (wantsDocument(ask)) return true;
  if (ask.length < 12 || ask.length > 4_000 || QUOTED.test(ask) || ABOUT.test(ask) || DECLINED.test(ask) || explicitlyNoPublicSearch(ask)) return false;
  if (EXPLICIT.test(ask) || ADDRESSED.test(ask)) return true;
  const kinds = [LOOKUP, DRAW, BUILD, CALENDAR].filter((kind) => kind.test(ask)).length;
  return kinds >= 2 || (kinds === 1 && SAVE.test(ask) && DRAW.test(ask) && BUILD.test(ask));
}

const SECOND = re(String.raw`(?:,|[.;!?]|\n|\s(?:и|а\s+также|а\s+потом|затем|потом|после\s+этого|and|then|және))\s*(?:(?:мне|нам|ещё|потом|затем|сразу|please|also)\s+)*(?:сдела|созда|собер|напиш|состав|оформ|подготов|посчита|рассчита|сравн|проанализ|нарису|добав|внес|отправ|запиш|сохран|перевед|распиш|make|create|write|build|compare|calculate|draw|add|save|send|жаса|жаз|салыстыр)\p{L}*`);
/** "Найди … и сделай …": a search alone would lose the second half, so the planner decides. */
export const moreThanLookup = (text: string): boolean => SECOND.test(text);

/** Several short queries for one question: the question itself, then each site or product it names. */
export function searchQueries(brief: string, planned: readonly string[] = [], max = 3): string[] {
  const out: string[] = [];
  const add = (value: string) => {
    const query = value.replace(/\s+/g, " ").trim().slice(0, 180);
    if (query.length >= 3 && !out.some((item) => item.toLowerCase() === query.toLowerCase()) && out.length < max) out.push(query);
  };
  add(brief);
  for (const query of planned) add(query);
  const sites = [...new Set([...brief.matchAll(/(?<![\p{L}\p{N}@.-])(?:[a-z0-9-]{2,40}\.)+(?:com|net|org|io|ai|ac|dev|app|co|ru|kz|navy|xyz|me|cloud|space|tech|pro|info|by|uz)(?![\p{L}\p{N}.-])/giu)].map((match) => match[0].toLowerCase()))];
  if (sites.length >= 2) {
    const topic = /(?:цен|тариф|стои|pric|cost|баға)/iu.test(brief) ? " цены тарифы" : " обзор";
    for (const site of sites) add(site + topic);
  }
  return out;
}
