import { explicitlyNoPublicSearch } from "../search-intent-guard.ts";

const QUOTED = /^\s*["'«“„>]|(?:^|\n).{0,6}[\x60~]{3}|(?:^|[\s,.!?;—-])(?:фраз[ауые]|формулировк[ауы]|цитат[ауые]|пример\s+(?:запроса|промпта)|the phrase|sample prompt)(?=$|[^\p{L}])/iu;
const DECLINED = /(?:^|[^\p{L}])(?:не\s+(?:надо|нужно|запускай|ищи|рисуй|сохраняй|создавай|делай)|без\s+(?:агента|файлов|картин\p{L}*)|don['’]t|do\s+not|without)(?=$|[^\p{L}])/iu;
const ABOUT = /^(?:а\s+)?(?:что\s+(?:такое|умеет|значит)|как\s+(?:работает|устроен|включить|сделать|создать|написать)|почему|зачем|чем\s+отлича\p{L}*|расскажи|объясни|what\s+is|how\s+(?:do|does|to)|why)(?=$|[^\p{L}])/iu;
const EXPLICIT = /(?:^|[^\p{L}])(?:(?:поработай|действуй|сделай|выполни|работай|реши|изучи)\p{L}*\s+(?:это\s+)?(?:как|в\s+режиме|в\s+роли)\s+агент\p{L}*|(?:запусти|подключи|включи)\s+агента|(?:сделай|выполни|изучи|собери|подготовь|найди|поработай)\p{L}*\s[^.!?\n]{0,200}?\s?в\s+фоне|проведи\s+(?:[\p{L}-]+\s+){0,2}исследование|(?:глубокое|полное|большое|подробное)\s+исследование|deep\s+research|in\s+the\s+background|(?:work|act)\s+as\s+an\s+agent|агент\s+ретінде|фонда\s+(?:орында|жаса))(?=$|[^\p{L}])/iu;
const ADDRESSED = /^(?:эй[\s,]+)?агент\s*[,:—-]\s*\S/iu;

const LOOKUP = /(?:^|[^\p{L}])(?:найди|поищи|сравни|изучи|исследуй|проанализируй|подбери|собери\s+(?:данные|информаци\p{L}*|список|цены|варианты|отзывы|источники)|find|compare|research|тап|салыстыр)(?:те)?(?=$|[^\p{L}])/iu;
const DRAW = /(?:^|[^\p{L}])(?:нарисуй|сгенерируй|сделай|создай|draw|generate|create)(?:те)?\s+(?:(?!и\s)[\p{L}-]+\s+){0,4}?(?:облож\p{L}*|картин\p{L}*|изображени\p{L}*|иллюстраци\p{L}*|баннер\p{L}*|логотип\p{L}*|cover|image|picture|illustration)|(?:^|[^\p{L}])нарисуй(?:те)?(?=$|[^\p{L}])/iu;
const BUILD = /(?:^|[^\p{L}])(?:сделай|создай|собери|напиши|подготовь|оформи|сверстай|build|make|create|write)(?:те)?\s+(?:(?!и\s)[\p{L}-]+\s+){0,4}?(?:сайт\p{L}*|страниц\p{L}*|лендинг\p{L}*|отч[её]т\p{L}*|презентаци\p{L}*|таблиц\p{L}*|документ\p{L}*|гайд\p{L}*|website|page|report|table)/iu;
/** A finished file is always work for the agent: it gathers the material and builds a real PDF, Word or PowerPoint. */
const DOCUMENT = /(?:^|[^\p{L}])(?:сделай|создай|собери|напиши|подготовь|оформи|сверстай|сгенерируй|составь|переделай|преврати|переведи|экспортируй|сохрани|конвертируй|жаса|дайында|build|make|create|write|prepare|generate|convert|export)(?:те)?\s[^?\n]{0,200}?(?:презентаци\p{L}*|презентация\p{L}*|слайд\p{L}*|(?<![\p{L}\p{N}.])(?:pdf|пдф|docx?|pptx?|word|ворд\p{L}*|powerpoint|presentation|slides?|deck)(?![\p{L}\p{N}]))/iu;
const CODE = /(?:^|[^\p{L}])(?:скрипт\p{L}*|код\p{L}{0,3}|функци\p{L}*|программ\p{L}*|библиотек\p{L}*|python|javascript|node|script|function|code|api)(?=$|[^\p{L}])/iu;
const SAVE = /(?:^|[^\p{L}])(?:сохрани|запиши|положи|закинь|save)(?:те)?(?=$|[^\p{L}])/iu;
const CALENDAR = /(?:^|[^\p{L}])(?:добавь|запиши|поставь|внеси|add)(?:те)?\s[^.!?\n]{0,80}?(?:в\s+календар\p{L}*|to\s+(?:my\s+|the\s+)?calendar|күнтізбе\p{L}*)/iu;

/** A request that plainly needs several different kinds of work, or names the agent itself. Doubtful ones go to the planner. */
export function directAgentTask(text: string): boolean {
  const ask = text.trim();
  if (ask.length < 12 || ask.length > 4_000 || QUOTED.test(ask) || ABOUT.test(ask) || DECLINED.test(ask) || explicitlyNoPublicSearch(ask)) return false;
  if (EXPLICIT.test(ask) || ADDRESSED.test(ask)) return true;
  if (DOCUMENT.test(ask) && !CODE.test(ask)) return true;
  const kinds = [LOOKUP, DRAW, BUILD, CALENDAR].filter((kind) => kind.test(ask)).length;
  return kinds >= 2 || (kinds === 1 && SAVE.test(ask) && DRAW.test(ask) && BUILD.test(ask));
}
