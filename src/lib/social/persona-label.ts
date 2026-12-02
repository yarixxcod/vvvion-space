import type { Lang } from "@/lib/i18n";

const labels: Record<string, [string, string, string, string]> = {
  psych: ["Psychologist", "Talk through your feelings", "Психолог", "Сезімдеріңізді бірге талқылайды"],
  jungkook: ["Jungkook", "A warm-hearted performer", "Чонгук", "Жылы жүзді өнерпаз"],
  socrates: ["Socrates", "Guides you with questions", "Сократ", "Сұрақ қойып, ойлантады"],
  chef: ["Chef", "Cook with what you have", "Аспаз", "Қолдағы азықтан ас әзірлейді"],
  marketer: ["Marketer", "Find your message and audience", "Маркетолог", "Аудитория мен оған сай мәтінді табады"],
  detective: ["Detective", "Makes sense of conflicting clues", "Тергеуші", "Шатасқан оқиғаның мәнін ашады"],
  tutor: ["Tutor", "Explains from the beginning", "Репетитор", "Басынан бастап түсіндіреді"],
  poet: ["Poet", "Finds just the right words", "Ақын", "Ойға дәл келетін сөзді табады"],
  coach: ["Fitness coach", "Training and daily routines", "Жаттықтырушы", "Жаттығу мен күн тәртібі"],
  historian: ["Historian", "Dates, places and sources", "Тарихшы", "Уақыт, орын және дереккөз"],
  editor: ["Editor", "Trims unnecessary words", "Редактор", "Артық сөзді қысқартады"],
  navigator: ["Navigator", "Plans routes and packing lists", "Жолсерік", "Бағыт пен сапарға қажет заттарды ұсынады"],
  stoic: ["Stoic", "Focus on what you can control", "Стоик", "Қолыңыздан келетін іске көңіл бөледі"],
  night: ["Night radio", "A quiet late-night host", "Түнгі эфир", "Түнгі радионың байсалды жүргізушісі"],
  archivist: ["Archivist", "Organizes your notes", "Мұрағатшы", "Жазбаларды реттейді"],
  translator: ["Translator", "Gets the meaning across naturally", "Аудармашы", "Мағынаны табиғи жеткізеді"],
  lawyer: ["Lawyer", "Explains documents in plain language", "Заңгер", "Құжатты қарапайым тілмен түсіндіреді"],
  gardener: ["Gardener", "What to plant and when", "Бағбан", "Нені қашан егуге болатынын айтады"],
  programmer: ["Programmer", "Code, websites and debugging", "Бағдарламашы", "Код, сайт және қателерді түзету"],
  analyst: ["Analyst", "Data, tables and clear conclusions", "Талдаушы", "Деректер, кестелер және нақты қорытынды"],
};

export function localizePersona<T extends { id: string; name: string; role: string }>(item: T, lang: Lang) {
  const row = labels[item.id];
  if (!row || lang === "ru") return item;
  const offset = lang === "kk" ? 2 : 0;
  return { ...item, name: row[offset], role: row[offset + 1] };
}
