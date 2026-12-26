import type { FaqItem, Lang } from "@/lib/i18n";

type Plan = { name: string; price: string; items: string[]; not?: string[] };
type Feature = { name: string; text: string; slug?: string };

export type LandingText = {
  title: string; description: string;
  nav: { features: string; all: string; results: string; prices: string; apps: string; faq: string; open: string; signIn: string };
  h1: string; lead: string; also: string;
  ask: { label: string; question: string; picture: string; askHint: string; drawHint: string; send: string; draw: string; left: string; none: string; noneLink: string };
  questions: string[]; pictures: string[];
  demo: {
    label: string; ask: string; change: string; seats: string; formats: Record<"pptx" | "pdf" | "docx" | "xlsx", string>;
    steps: [string, string, string]; heading: string; intro: string; costs: [string, string, string, string]; total: string; sheet: [string, string]; note: string; account: string; word: [string, string];
  };
  features: { title: string; lead: string; main: Feature[] };
  all: { title: string; lead: string; parts: { name: string; line: string; text: string; links: [string, string][] }[] };
  apps: { title: string; lead: string; mine: string; download: string; page: string; version: string; android: string; windows: string; linux: string; iphone: string; iphoneSteps: string };
  models: { name: string; own: string };
  results: { title: string; lead: string; cafe: [string, string]; glass: [string, string]; ask: string; answer: string; sources: string };
  prices: { title: string; lead: string; free: Plan; account: Plan & { perDay: string; noCap: string }; premium: Plan & { perDay: string; about: string; coins: string }; tryUp: string; create: string; more: string };
  topics: string; bot: string;
  faqTitle: string; faq: FaqItem[];
  foot: { about: string; legal: string; updates: string; api: string; note: string };
};

export const LANDING: Record<Lang, LandingText> = {
  ru: {
    title: "VVVion Space — чат с ИИ: ответы, картинки и готовые файлы",
    description: "Чат с ИИ на русском: отвечает, ищет в интернете, рисует картинки и делает презентации, PDF, Word и Excel. Три вопроса и картинка без регистрации.",
    nav: { features: "Возможности", all: "Всё в одном", results: "Примеры", prices: "Тарифы", apps: "Приложения", faq: "Вопросы", open: "Открыть чат", signIn: "Войти" },
    h1: "Чат с ИИ, который доводит дело до готового файла",
    lead: "Отвечает, ищет в интернете, рисует и собирает презентации, PDF, Word и Excel. Начать можно прямо здесь, без регистрации.",
    also: "А ещё переписка с друзьями, игры за вубли и полезные сервисы. Всё в одном аккаунте.",
    ask: {
      label: "Что нужно сделать?", question: "Вопрос", picture: "Картинка",
      askHint: "Например: сравни ипотеку на 10 и на 20 лет", drawHint: "Например: уютная кофейня зимним вечером, акварель",
      send: "Спросить", draw: "Нарисовать",
      left: "Без входа осталось вопросов: {questions}, картинок: {pictures}", none: "Пробные запросы закончились.", noneLink: "Войдите, чтобы продолжить бесплатно",
    },
    questions: ["Объясни договор аренды простыми словами", "Составь меню на неделю на двоих", "Напиши вежливый отказ клиенту", "Чем заняться в Алматы в выходные?"],
    pictures: ["Кот-космонавт на окне, мягкий свет", "Логотип пекарни: колос и солнце", "Горы на рассвете, минимализм", "Открытка на день рождения с пионами"],
    demo: {
      label: "Пример работы", ask: "Сделай расчёт кофейни на 30 мест: презентацию, PDF, Word и таблицу", change: "Пересчитай на {n} мест", seats: "Мест в зале",
      formats: { pptx: "PowerPoint", pdf: "PDF", docx: "Word", xlsx: "Excel" },
      steps: ["Нашёл цены", "Посчитал расходы", "Собрал 4 файла"],
      heading: "Кофейня на {n} мест", intro: "Сколько денег нужно до открытия и на что они уйдут.",
      costs: ["Ремонт зала", "Оборудование", "Мебель", "Запас 10 %"], total: "Итого", sheet: ["Статья", "Сумма"],
      note: "Цифры условные. Передвиньте ползунок, и файлы пересчитаются, как после сообщения в чате.",
      account: "Файлы делаются после бесплатного входа",
      word: ["Для запуска кофейни на {n} мест нужно около {total}, с запасом 10 % на непредвиденное.", "Больше всего уйдёт на ремонт ({fit}) и оборудование ({gear}). Мебель обойдётся в {chairs}."],
    },
    features: {
      title: "Что здесь есть", lead: "Чат, который не только отвечает, но и доделывает работу.",
      main: [
        { name: "Документы", text: "Презентация, PDF, Word и Excel по одному сообщению, можно сразу несколько. Присланный файл прочитает и переделает." },
        { name: "Большие задания", text: "Идут на сервере, пока вы заняты. Страницу можно закрыть: результат придёт в чат." },
        { name: "Поиск", text: "Свежие ответы со ссылками на страницы, откуда они взяты." },
        { name: "Картинки", text: "Несколько моделей на выбор. Можно попросить исправить готовое." },
        { name: "Голос", text: "Диктуйте вопрос, слушайте ответ или говорите с ИИ вживую." },
        { name: "Свой ключ", text: "Подойдёт любой адрес, совместимый с OpenAI. Задания и файлы работают и с ним." },
      ],
    },
    all: {
      title: "Всё в одном приложении", lead: "Чат с ИИ — только первая дверь. За ней тот же аккаунт и те же файлы.",
      parts: [
        { name: "ИИ", line: "сделает за вас", text: "Ответит, найдёт в сети, нарисует и соберёт готовый файл.",
          links: [["Бот в Telegram", "telegram"], ["Диск со всем, что сделал ИИ", "disk"], ["Приложения для Android, Windows и Linux", "apps"]] },
        { name: "Люди", line: "общайтесь с друзьями", text: "Длинную переписку ИИ перескажет в двух словах.",
          links: [["Чаты, группы, звонки и кружки", "messages"], ["Лента и сторис", "feed"], ["Стикеры и подарки", "shop"]] },
        { name: "Досуг и инструменты", line: "всё под рукой", text: "Отдохнуть и решить мелкие дела, не уходя на другие сайты.",
          links: [["Игры, книги, видео и музыка", "play"], ["Погода, новости, курсы и календарь", "services"], ["Кошелёк с вублями", "bank"]] },
      ],
    },
    apps: {
      title: "Приложения", lead: "Чаты и файлы общие: начните на телефоне, продолжите на компьютере.", mine: "Для вашего устройства", download: "Скачать", page: "К загрузке", version: "версия {v}",
      android: "Телефоны и планшеты", windows: "64-бит, обновляется само", linux: "deb для Ubuntu, Debian и Mint, rpm для Fedora и openSUSE",
      iphone: "Ставится из Safari", iphoneSteps: "«Поделиться», затем «На экран Домой»",
    },
    models: { name: "Сейчас в чате:", own: "и любая модель по вашему ключу" },
    results: {
      title: "Что получается", lead: "Попросили обычными словами, получили готовое.",
      cafe: ["Нарисуй кофейню: тёплое дерево, дневной свет, много растений", "Светлая кофейня с деревянными столами, стойкой и растениями у окна, картинка ИИ"],
      glass: ["Фон для слайдов: стеклянные сферы на тёмном", "Прозрачные стеклянные сферы на тёмном фоне, картинка ИИ"],
      ask: "Какая гора в Казахстане самая высокая?", answer: "Хан-Тенгри. Её высота 6995 м, а вместе с ледником на вершине около 7010 м.", sources: "Откуда ответ",
    },
    prices: {
      title: "Сколько стоит", lead: "Начните без регистрации. Платить нужно, только если захотите больше.",
      free: { name: "Без входа", price: "0", items: ["3 вопроса на пробу", "1 картинка на пробу", "История в этом браузере"], not: ["Файлы и большие задания"] },
      account: { name: "С аккаунтом", price: "Бесплатно", perDay: "{n} запросов в сутки", noCap: "Запросы каждый день", items: ["Файлы PowerPoint, PDF, Word и Excel", "Большие задания на сервере", "История на всех устройствах", "Свой API-ключ"] },
      premium: { name: "Premium", price: "{coins} вублей", perDay: "{n} запросов в сутки", about: "примерно {money} на {days} дней", coins: "на {days} дней", items: ["В 5 раз больше токенов ИИ", "Модели Premium и Forge", "+500 МБ на диске", "Персонажи и рамка Premium"] },
      tryUp: "Попробовать", create: "Создать аккаунт", more: "Вубли — внутренняя валюта сайта. Цена в вашей валюте примерная и меняется вместе с курсом.",
    },
    topics: "Подробнее о возможностях", bot: "Открыть бота",
    faqTitle: "Частые вопросы",
    faq: [
      { q: "Это бесплатно?", a: "Да. Без входа можно задать три вопроса и нарисовать одну картинку. С бесплатным аккаунтом запас запросов обновляется каждый день. Premium увеличивает этот запас." },
      { q: "Какие файлы умеет делать ИИ?", a: "Презентации PowerPoint, документы Word, PDF и таблицы Excel с формулами. Их можно скачать и править дальше в обычных программах." },
      { q: "Можно подключить свой API-ключ?", a: "Да. В настройках чата добавьте адрес, совместимый с OpenAI, и ключ. Модель выберете сами." },
      { q: "На каких устройствах работает?", a: "В любом современном браузере и в приложениях для Android, Windows и Linux. На iPhone сайт ставится на экран «Домой» через Safari." },
      { q: "Можно ли полагаться на ответы ИИ?", a: "ИИ ошибается. Проверяйте важное сами, особенно в вопросах здоровья, права и денег. Для ответов из поиска рядом есть ссылки на источники." },
      { q: "Кому подходит сервис?", a: "Людям старше 18 лет. Интерфейс есть на русском, английском и казахском." },
    ],
    foot: { about: "О проекте", legal: "Условия и конфиденциальность", updates: "Что нового", api: "Сравнение моделей", note: "18+. Ответы и картинки создаёт ИИ, проверяйте важное." },
  },
  en: {
    title: "VVVion Space — AI chat for answers, pictures and finished files",
    description: "An AI chat that answers, searches the web, draws pictures and makes PowerPoint, PDF, Word and Excel files. Three questions and a picture without signing up.",
    nav: { features: "Features", all: "All in one", results: "Examples", prices: "Pricing", apps: "Apps", faq: "Questions", open: "Open the chat", signIn: "Sign in" },
    h1: "The AI chat that hands you the finished file",
    lead: "It answers, searches the web, draws, and builds PowerPoint, PDF, Word and Excel files. Start right here, no sign-up.",
    also: "Plus chats with friends, games for vubli and handy services. All in one account.",
    ask: {
      label: "What do you need done?", question: "Question", picture: "Picture",
      askHint: "For example: compare a 10-year and a 20-year mortgage", drawHint: "For example: a cosy café on a winter evening, watercolour",
      send: "Ask", draw: "Draw",
      left: "Left without signing in: questions {questions}, pictures {pictures}", none: "The trial requests are used up.", noneLink: "Sign in to go on for free",
    },
    questions: ["Explain a rental contract in plain words", "Plan a week of dinners for two", "Write a polite no to a client", "How do I start running from zero?"],
    pictures: ["An astronaut cat on a windowsill, soft light", "A bakery logo: wheat and sun", "Mountains at dawn, minimalist", "A birthday card with peonies"],
    demo: {
      label: "An example", ask: "Work out a café for 30 seats: slides, a PDF, a Word document and a spreadsheet", change: "Redo it for {n} seats", seats: "Seats",
      formats: { pptx: "PowerPoint", pdf: "PDF", docx: "Word", xlsx: "Excel" },
      steps: ["Found prices", "Worked out costs", "Built 4 files"],
      heading: "A café for {n} seats", intro: "How much it takes to open, and where the money goes.",
      costs: ["Fitting out", "Equipment", "Furniture", "10% reserve"], total: "Total", sheet: ["Item", "Amount"],
      note: "The numbers are made up. Move the slider and the files are redone, as they would be after a message in the chat.",
      account: "Files need a free account",
      word: ["Opening a café for {n} seats takes about {total}, with a 10% reserve for surprises.", "Most of it goes on fitting out ({fit}) and equipment ({gear}). Furniture comes to {chairs}."],
    },
    features: {
      title: "What you get", lead: "A chat that answers and also finishes the job.",
      main: [
        { name: "Documents", text: "Slides, PDF, Word and Excel from one message, several at once if you like. Send a file and it will read and rework it." },
        { name: "Long jobs", text: "They run on the server while you are busy. Close the page: the result comes to your chat." },
        { name: "Search", text: "Fresh answers with links to the pages they came from." },
        { name: "Pictures", text: "Several models to choose from. Ask for changes to a finished picture." },
        { name: "Voice", text: "Dictate a question, listen to the answer, or talk to the AI live." },
        { name: "Your own key", text: "Any OpenAI-compatible address works, for long jobs and files too." },
      ],
    },
    all: {
      title: "Everything in one app", lead: "The AI chat is only the first door. Behind it are the same account and the same files.",
      parts: [
        { name: "AI", line: "does it for you", text: "It answers, searches the web, draws and hands you a finished file.",
          links: [["Telegram bot", "telegram"], ["A disk with everything the AI made", "disk"], ["Apps for Android, Windows and Linux", "apps"]] },
        { name: "People", line: "keep in touch with friends", text: "The AI retells a long conversation in a few words.",
          links: [["Chats, groups, calls and video notes", "messages"], ["Feed and stories", "feed"], ["Stickers and gifts", "shop"]] },
        { name: "Leisure and tools", line: "all at hand", text: "Take a break and get small things done without leaving for other sites.",
          links: [["Games, books, video and music", "play"], ["Weather, news, rates and calendar", "services"], ["A wallet with vubli", "bank"]] },
      ],
    },
    apps: {
      title: "Apps", lead: "Chats and files are shared: start on the phone, carry on at the computer.", mine: "For your device", download: "Download", page: "Go to download", version: "version {v}",
      android: "Phones and tablets", windows: "64-bit, updates itself", linux: "deb for Ubuntu, Debian and Mint, rpm for Fedora and openSUSE",
      iphone: "Installed from Safari", iphoneSteps: "Share, then Add to Home Screen",
    },
    models: { name: "In the chat now:", own: "and any model with your own key" },
    results: {
      title: "What comes out", lead: "Asked for in plain words, ready to use.",
      cafe: ["Draw a café: warm wood, daylight, lots of plants", "A bright café with wooden tables, a counter and plants by the window, an AI picture"],
      glass: ["A slide background: glass spheres on dark", "Clear glass spheres on a dark background, an AI picture"],
      ask: "What is the highest mountain in Kazakhstan?", answer: "Khan Tengri. It is 6,995 m high, or about 7,010 m with the ice cap on its summit.", sources: "Where this comes from",
    },
    prices: {
      title: "What it costs", lead: "Start without signing up. You pay only if you want more.",
      free: { name: "Without signing in", price: "0", items: ["3 questions to try", "1 picture to try", "History in this browser"], not: ["Files and long jobs"] },
      account: { name: "With an account", price: "Free", perDay: "{n} requests a day", noCap: "Requests every day", items: ["PowerPoint, PDF, Word and Excel files", "Long jobs on the server", "History on all devices", "Your own API key"] },
      premium: { name: "Premium", price: "{coins} vubli", perDay: "{n} requests a day", about: "about {money} for {days} days", coins: "for {days} days", items: ["5 times more AI tokens", "Premium models and Forge", "+500 MB on your disk", "Premium characters and border"] },
      tryUp: "Try it", create: "Create an account", more: "Vubli are the site’s own coins. The price in your currency is approximate and moves with the rate.",
    },
    topics: "More about what it does", bot: "Open the bot",
    faqTitle: "Common questions",
    faq: [
      { q: "Is it free?", a: "Yes. Without signing in you can ask three questions and draw one picture. A free account gets a new allowance of requests every day. Premium makes that allowance larger." },
      { q: "What files can the AI make?", a: "PowerPoint slides, Word documents, PDFs and Excel spreadsheets with formulas. Download them and keep editing in the usual programs." },
      { q: "Can I use my own API key?", a: "Yes. Add an OpenAI-compatible address and a key in the chat settings, and pick the model yourself." },
      { q: "Which devices does it work on?", a: "Any modern browser, plus apps for Android, Windows and Linux. On an iPhone the site goes on the Home Screen from Safari." },
      { q: "Can I rely on AI answers?", a: "AI makes mistakes. Check what matters yourself, above all in health, law and money. Answers from search come with links to their sources." },
      { q: "Who is it for?", a: "People over 18. The interface is in English, Russian and Kazakh." },
    ],
    foot: { about: "About", legal: "Terms and privacy", updates: "What’s new", api: "Model comparison", note: "18+. Answers and pictures are made by AI, so check what matters." },
  },
  kk: {
    title: "VVVion Space — ЖИ чаты: жауап, сурет және дайын файл",
    description: "ЖИ чаты жауап береді, интернеттен іздейді, сурет салады, PowerPoint, PDF, Word және Excel файлдарын жасайды. Үш сұрақ пен бір сурет тіркелусіз.",
    nav: { features: "Мүмкіндіктер", all: "Бәрі бірге", results: "Үлгілер", prices: "Тарифтер", apps: "Қолданбалар", faq: "Сұрақтар", open: "Чатты ашу", signIn: "Кіру" },
    h1: "Істі дайын файлға дейін жеткізетін ЖИ чаты",
    lead: "Жауап береді, интернеттен іздейді, сурет салады, PowerPoint, PDF, Word және Excel файлдарын жинайды. Тіркелмей-ақ осы жерден бастаңыз.",
    also: "Оған қоса достармен хат алмасу, вублиге ойындар және пайдалы қызметтер. Бәрі бір аккаунтта.",
    ask: {
      label: "Не істеу керек?", question: "Сұрақ", picture: "Сурет",
      askHint: "Мысалы: 10 және 20 жылдық ипотеканы салыстыр", drawHint: "Мысалы: қысқы кештегі жайлы кофехана, акварель",
      send: "Сұрау", draw: "Салу",
      left: "Кірмей қалғаны: {questions} сұрақ, {pictures} сурет", none: "Сынақ сұраулары бітті.", noneLink: "Тегін жалғастыру үшін кіріңіз",
    },
    questions: ["Жалдау шартын қарапайым тілмен түсіндір", "Екі адамға бір апталық ас мәзірін құр", "Клиентке сыпайы бас тарту хатын жаз", "Демалыста Алматыда не істеуге болады?"],
    pictures: ["Терезедегі ғарышкер мысық, жұмсақ жарық", "Наубайхана логотипі: масақ пен күн", "Таңғы таулар, минимализм", "Пион гүлдері бар туған күн ашықхаты"],
    demo: {
      label: "Жұмыс үлгісі", ask: "30 орындық кофехананы есепте: презентация, PDF, Word және кесте", change: "{n} орынға қайта есепте", seats: "Залдағы орын",
      formats: { pptx: "PowerPoint", pdf: "PDF", docx: "Word", xlsx: "Excel" },
      steps: ["Бағаны тапты", "Шығынды есептеді", "4 файл жинады"],
      heading: "{n} орындық кофехана", intro: "Ашылғанға дейін қанша ақша керек және ол неге жұмсалады.",
      costs: ["Залды жөндеу", "Жабдық", "Жиһаз", "10 % қор"], total: "Барлығы", sheet: ["Бап", "Сома"],
      note: "Сандар шартты. Жүгірткіні жылжытыңыз: чаттағы хабарламадан кейінгідей файлдар қайта есептеледі.",
      account: "Файлдар тегін кіргеннен кейін жасалады",
      word: ["{n} орындық кофехана ашуға шамамен {total} керек, оның ішінде күтпеген шығынға 10 % қор бар.", "Ең көп ақша жөндеуге ({fit}) және жабдыққа ({gear}) кетеді. Жиһаз құны {chairs}."],
    },
    features: {
      title: "Мұнда не бар", lead: "Жауап беріп қана қоймай, жұмысты аяғына жеткізетін чат.",
      main: [
        { name: "Құжаттар", text: "Бір хабарламамен презентация, PDF, Word және Excel, бірден бірнешеуі де болады. Жіберген файлды оқып, қайта жасайды." },
        { name: "Үлкен тапсырмалар", text: "Сіз бос болмағанда серверде орындалады. Бетті жаба беріңіз: нәтиже чатқа келеді." },
        { name: "Іздеу", text: "Дереккөз беттеріне сілтемесі бар жаңа жауаптар." },
        { name: "Суреттер", text: "Таңдауға бірнеше модель бар. Дайын суретті түзетуді сұрауға болады." },
        { name: "Дауыс", text: "Сұрақты айтып жаздырыңыз, жауапты тыңдаңыз немесе ЖИ-мен тікелей сөйлесіңіз." },
        { name: "Өз кілтіңіз", text: "OpenAI-үйлесімді кез келген мекенжай жарайды. Тапсырмалар мен файлдар онымен де істейді." },
      ],
    },
    all: {
      title: "Бәрі бір қолданбада", lead: "ЖИ чаты — алғашқы есік қана. Оның ар жағында сол аккаунт пен сол файлдар.",
      parts: [
        { name: "ЖИ", line: "сіз үшін жасайды", text: "Жауап береді, желіден табады, сурет салады және дайын файл жинайды.",
          links: [["Telegram боты", "telegram"], ["ЖИ жасағанның бәрі сақталған диск", "disk"], ["Android, Windows және Linux қолданбалары", "apps"]] },
        { name: "Адамдар", line: "достармен сөйлесіңіз", text: "Ұзақ хат алмасуды ЖИ бірнеше сөзбен айтып береді.",
          links: [["Чаттар, топтар, қоңыраулар және бейнехабарлар", "messages"], ["Таспа және сторис", "feed"], ["Стикерлер мен сыйлықтар", "shop"]] },
        { name: "Демалыс пен құралдар", line: "бәрі қол астында", text: "Басқа сайтқа өтпей-ақ демалып, ұсақ істерді бітіріңіз.",
          links: [["Ойын, кітап, бейне және музыка", "play"], ["Ауа райы, жаңалық, бағам және күнтізбе", "services"], ["Вубли әмияны", "bank"]] },
      ],
    },
    apps: {
      title: "Қолданбалар", lead: "Чаттар мен файлдар ортақ: телефонда бастап, компьютерде жалғастырыңыз.", mine: "Сіздің құрылғыңызға", download: "Жүктеу", page: "Жүктеу бетіне", version: "нұсқа {v}",
      android: "Телефондар мен планшеттер", windows: "64-бит, өзі жаңарады", linux: "Ubuntu, Debian, Mint үшін deb, Fedora мен openSUSE үшін rpm",
      iphone: "Safari арқылы орнатылады", iphoneSteps: "«Бөлісу», содан кейін «Үй экранына»",
    },
    models: { name: "Қазір чатта:", own: "және өз кілтіңізбен кез келген модель" },
    results: {
      title: "Не шығады", lead: "Қарапайым сөзбен сұрадыңыз, дайынын алдыңыз.",
      cafe: ["Кофехана сал: жылы ағаш, күн жарығы, көп өсімдік", "Ағаш үстелдері, сөресі және терезе жанында өсімдіктері бар жарық кофехана, ЖИ суреті"],
      glass: ["Слайдқа фон: қараңғы түсте шыны шарлар", "Қараңғы фондағы мөлдір шыны шарлар, ЖИ суреті"],
      ask: "Қазақстандағы ең биік тау қайсы?", answer: "Хан Тәңірі. Биіктігі 6995 м, ұшындағы мұздықпен бірге шамамен 7010 м.", sources: "Жауап қайдан алынды",
    },
    prices: {
      title: "Бағасы", lead: "Тіркелмей бастаңыз. Көбірек керек болса ғана төлейсіз.",
      free: { name: "Кірмей", price: "0", items: ["Сынауға 3 сұрақ", "Сынауға 1 сурет", "Тарих осы браузерде"], not: ["Файлдар мен үлкен тапсырмалар"] },
      account: { name: "Аккаунтпен", price: "Тегін", perDay: "Тәулігіне {n} сұрау", noCap: "Күн сайын сұраулар", items: ["PowerPoint, PDF, Word және Excel файлдары", "Сервердегі үлкен тапсырмалар", "Тарих барлық құрылғыда", "Өз API кілтіңіз"] },
      premium: { name: "Premium", price: "{coins} вубль", perDay: "Тәулігіне {n} сұрау", about: "{days} күнге шамамен {money}", coins: "{days} күнге", items: ["ЖИ токендері 5 есе көп", "Premium модельдері мен Forge", "Дискіде +500 МБ", "Premium кейіпкерлері мен жиегі"] },
      tryUp: "Байқап көру", create: "Аккаунт ашу", more: "Вубль — сайттың ішкі валютасы. Сіздің валютаңыздағы баға шамамен алынған және бағаммен бірге өзгереді.",
    },
    topics: "Мүмкіндіктер туралы толығырақ", bot: "Ботты ашу",
    faqTitle: "Жиі қойылатын сұрақтар",
    faq: [
      { q: "Бұл тегін бе?", a: "Иә. Кірмей үш сұрақ қойып, бір сурет салуға болады. Тегін аккаунтта сұрау қоры күн сайын жаңарады. Premium бұл қорды көбейтеді." },
      { q: "ЖИ қандай файл жасай алады?", a: "PowerPoint презентациялары, Word құжаттары, PDF және формуласы бар Excel кестелері. Оларды жүктеп алып, әдеттегі бағдарламаларда өңдей бересіз." },
      { q: "Өз API кілтімді қоса аламын ба?", a: "Иә. Чат баптауына OpenAI-үйлесімді мекенжай мен кілтті қосыңыз. Модельді өзіңіз таңдайсыз." },
      { q: "Қандай құрылғыларда жұмыс істейді?", a: "Кез келген заманауи браузерде және Android, Windows, Linux қолданбаларында. iPhone-да сайт Safari арқылы Үй экранына қойылады." },
      { q: "ЖИ жауабына сенуге бола ма?", a: "ЖИ қателеседі. Маңыздысын, әсіресе денсаулық, құқық және ақша мәселесін өзіңіз тексеріңіз. Іздеу жауаптарының жанында дереккөз сілтемелері бар." },
      { q: "Қызмет кімге арналған?", a: "18 жастан асқан адамдарға. Интерфейс қазақ, орыс және ағылшын тілдерінде." },
    ],
    foot: { about: "Жоба туралы", legal: "Шарттар мен құпиялық", updates: "Не жаңалық", api: "Модельдерді салыстыру", note: "18+. Жауап пен суретті ЖИ жасайды, маңыздысын тексеріңіз." },
  },
};
