import { ArrowUpRight, BarChart3, Boxes, FolderOpen, MessagesSquare, Smartphone, Sparkles, type LucideIcon } from "lucide-react";
import { useLang } from "@/lib/lang";

const cards = [
  { icon: Sparkles, href: "/", ru: ["ИИ-чат", "Задайте вопрос, приложите документ или попросите найти источники. Готовый диалог можно скачать в Markdown."], en: ["AI chat", "Ask a question, attach a document, or request sources. Download a conversation as Markdown when it’s ready."], kk: ["ЖИ чаты", "Сұрақ қойыңыз, құжат тіркеңіз немесе дереккөз іздеуді сұраңыз. Дайын диалогты Markdown форматында жүктеңіз."] },
  { icon: BarChart3, href: "/ai-bench", ru: ["AI Bench", "Сравните до трёх моделей из чата по бенчмаркам, контексту и дате выхода."], en: ["AI Bench", "Compare up to three chat models by benchmarks, context window, and release date."], kk: ["AI Bench", "Үш чат үлгісіне дейін сынақтары, контекст көлемі және шыққан күні бойынша салыстырыңыз."] },
  { icon: MessagesSquare, href: "/c/messages", ru: ["Чаты", "Общайтесь с друзьями и группами. Есть голосовые, реакции, поиск и лента."], en: ["Chats", "Chat with friends and groups, send voice notes and reactions, and browse the feed."], kk: ["Чаттар", "Достарыңызбен және топтармен сөйлесіңіз, дауыстық хабар мен реакция жіберіңіз, лентаны қараңыз."] },
  { icon: FolderOpen, href: "/c/disk", ru: ["Хранилище", "Храните файлы и возвращайтесь к картинкам и аудио, созданным в чате."], en: ["Storage", "Keep your files and return to the images and audio you made in chat."], kk: ["Хранилище", "Файлдарыңызды сақтаңыз және чатта жасалған суреттер мен аудиоға қайта оралыңыз."] },
  { icon: Boxes, href: "/c/services", ru: ["Сервисы", "Календарь, погода, курсы валют и другие инструменты рядом с чатом."], en: ["Services", "Calendar, weather, exchange rates and other tools alongside chat."], kk: ["Қызметтер", "Күнтізбе, ауа райы, валюта бағамы және басқа құралдар чаттың жанында."] },
  { icon: Smartphone, href: "/c/apps", ru: ["Приложения", "Возьмите VVVion с собой на Android или откройте на компьютере с Windows или Linux с тем же аккаунтом."], en: ["Apps", "Take VVVion with you on Android or open it on a Windows or Linux computer with the same account."], kk: ["Қолданбалар", "VVVion-ды Android құрылғысында не Windows пен Linux компьютерінде бір аккаунтпен ашыңыз."] },
] as const satisfies ReadonlyArray<{icon: LucideIcon; href: string; ru: readonly string[]; en: readonly string[]; kk: readonly string[]}>;

const copy = {
  ru: { tag: "Знакомство с VVVion", title: "Начните с одного дела", intro: "Выберите модель для задачи, обсудите результат в Чатах и сохраните нужное в Хранилище. Или просто откройте один инструмент, который нужен сейчас." },
  en: { tag: "Meet VVVion", title: "Start with one thing", intro: "Choose a model for your task, discuss the result in Chats and save what matters to Storage. Or just open the one tool you need right now." },
  kk: { tag: "VVVion-мен танысу", title: "Бір істен бастаңыз", intro: "Тапсырмаңызға үлгі таңдаңыз, нәтижені Чаттарда талқылаңыз және керегін Қоймаға сақтаңыз. Не дәл қазір қажет құралды ғана ашыңыз." },
} as const;

export function AboutGuide() {
  const lang = useLang();
  const t = copy[lang];
  return <section className="mt-4 overflow-hidden rounded-[1.6rem] border border-line bg-elev" aria-labelledby="about-guide-heading">
    <header className="relative overflow-hidden border-b border-line bg-subtle px-4 py-5 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -end-10 -top-20 size-64 rounded-full bg-accent/15 blur-[58px]" />
      <p className="relative text-xs font-semibold tracking-wide text-accent">{t.tag}</p>
      <h2 id="about-guide-heading" className="relative mt-1 font-serif text-3xl tracking-tight">{t.title}</h2>
      <p className="relative mt-2 max-w-prose text-sm leading-relaxed text-muted sm:text-base">{t.intro}</p>
    </header>
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-2 p-3">
      {cards.map(({ icon: Icon, href, ...translations }) => {
        const [name, description] = translations[lang];
        const path = href + (href.includes("?") ? "&" : "?") + "lang=" + lang;
        return <li key={href} className="min-w-0">
          <a href={path} className="group flex h-full min-h-20 items-start gap-3 rounded-2xl border border-line bg-bg p-3 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon className="size-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-fg">{name}</span>
              <span className="mt-1 block text-sm leading-snug text-muted">{description}</span>
            </span>
            <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-faint group-hover:text-accent" aria-hidden="true" />
          </a>
        </li>;
      })}
    </ul>
  </section>;
}
