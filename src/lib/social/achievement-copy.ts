import type { Lang } from "../i18n.ts";

type Copy = readonly [title: string, text: string];
const achievements: Readonly<Partial<Record<string, Record<Exclude<Lang, "ru">, Copy>>>> = {
  mail: { en: ["Email", "Verify your email address"], kk: ["Электрондық пошта", "Пошта мекенжайын растаңыз"] },
  place: { en: ["Location", "Add your country or city"], kk: ["Орналасқан жер", "Еліңізді немесе қалаңызды көрсетіңіз"] },
  hello: { en: ["First word", "Send your first message"], kk: ["Алғашқы сөз", "Алғашқы хабарыңызды жіберіңіз"] },
  writer: { en: ["Ten messages", "Send ten messages"], kk: ["Он хабарлама", "Он хабарлама жіберіңіз"] },
  friend: { en: ["A friend", "Add a friend"], kk: ["Дос", "Дос қосыңыз"] },
  file: { en: ["Attachment", "Send a file"], kk: ["Тіркеме", "Файл жіберіңіз"] },
  post: { en: ["Post", "Publish a post in the feed"], kk: ["Жазба", "Жаңалықтар таспасында жазба жариялаңыз"] },
  book: { en: ["Bookshelf", "Add a book"], kk: ["Кітап сөресі", "Кітап қосыңыз"] },
  "pet-week": { en: ["Caring friend", "Seven days of care for your vion"], kk: ["Қамқор дос", "Вионға жеті күн қамқорлық"] },
  "pet-month": { en: ["A vion's best friend", "Thirty days of care for your vion"], kk: ["Вионның ең жақсы досы", "Вионға отыз күн қамқорлық"] },
};

export function localizeAchievement(item: { code: string; title: string; text: string }, lang: Lang): { title: string; text: string } {
  const copy = lang === "ru" ? undefined : Object.hasOwn(achievements, item.code) ? achievements[item.code]?.[lang] : undefined;
  return copy ? { title: copy[0], text: copy[1] } : { title: item.title, text: item.text };
}
