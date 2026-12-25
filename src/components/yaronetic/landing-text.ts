import type { FaqItem, Lang } from "@/lib/i18n";

type Feature = { name: string; text: string; slug?: string };

export type LandingText = {
  title: string; description: string;
  nav: { features: string; apps: string; faq: string; open: string; signIn: string };
  h1: string; lead: string;
  ask: { label: string; question: string; picture: string; askHint: string; drawHint: string; send: string; draw: string; left: string; none: string; noneLink: string };
  questions: string[]; pictures: string[];
  demo: {
    label: string; ask: string; change: string; seats: string; formats: Record<"pptx" | "pdf" | "docx" | "xlsx", string>;
    steps: [string, string, string]; heading: string; intro: string; costs: [string, string, string, string]; total: string; sheet: [string, string]; note: string; account: string;
    money: { sign: string; scale: number; round: number };
  };
  features: { title: string; groups: { name: string; items: Feature[] }[] };
  apps: { title: string; lead: string; mine: string; download: string; page: string; version: string; android: string; windows: string; linux: string; iphone: string; iphoneSteps: string };
  account: { title: string; without: string; with: string; rows: [string, string, string][]; create: string };
  faqTitle: string; faq: FaqItem[];
  foot: { about: string; legal: string; updates: string; api: string; note: string };
};

export const LANDING: Record<Lang, LandingText> = {
  ru: {
    title: "VVVion Space — чат с ИИ: ответы, картинки и готовые файлы",
    description: "Чат с ИИ на русском: отвечает, ищет в интернете, рисует картинки и делает презентации, PDF, Word и Excel. Три вопроса и картинка без регистрации.",
    nav: { features: "Возможности", apps: "Приложения", faq: "Вопросы", open: "Открыть чат", signIn: "Войти" },
    h1: "Чат с ИИ, который доводит дело до готового файла",
    lead: "Отвечает, ищет в интернете, рисует и собирает презентации, PDF, Word и Excel. Начать можно прямо здесь, без регистрации.",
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
      money: { sign: "₽", scale: 1, round: 10_000 },
    },
    features: {
      title: "Что здесь есть",
      groups: [
        { name: "Работа с ИИ", items: [
          { name: "Документы", text: "Презентация, PDF, Word и Excel по одному сообщению, можно сразу несколько. Присланный файл прочитает и переделает." },
          { name: "Большие задания", text: "Идут на сервере, пока вы заняты. Страницу можно закрыть: результат придёт в чат." },
          { name: "Поиск", text: "Свежие ответы со ссылками на страницы, откуда они взяты." },
          { name: "Картинки", text: "Несколько моделей на выбор. Можно попросить исправить готовое." },
          { name: "Голос", text: "Диктуйте вопрос, слушайте ответ или говорите с ИИ вживую." },
          { name: "Свой ключ", text: "Подойдёт любой адрес, совместимый с OpenAI. Задания и файлы работают и с ним." },
        ] },
        { name: "Люди рядом", items: [
          { name: "Сообщения", text: "Личные чаты, группы, голосовые, стикеры и файлы.", slug: "messages" },
          { name: "Лента", text: "Записи и ответы тех, с кем вы в круге.", slug: "feed" },
          { name: "Бот в Telegram", text: "Тот же ИИ в мессенджере: ищет, рисует, делает файлы." },
        ] },
        { name: "Для себя", items: [
          { name: "Диск", text: "Картинки, документы и всё, что сделал ИИ, в одном месте.", slug: "disk" },
          { name: "Книги, видео и игры", text: "Читальня, смотрельня и несколько коротких игр.", slug: "play" },
          { name: "Погода, новости, курсы", text: "Коротко и без перехода на другие сайты.", slug: "services" },
        ] },
      ],
    },
    apps: {
      title: "Приложения", lead: "Чаты и файлы общие: начните на телефоне, продолжите на компьютере.", mine: "Для вашего устройства", download: "Скачать", page: "К загрузке", version: "версия {v}",
      android: "Телефоны и планшеты", windows: "64-бит, обновляется само", linux: "deb для Ubuntu, Debian и Mint, rpm для Fedora и openSUSE",
      iphone: "Ставится из Safari", iphoneSteps: "«Поделиться», затем «На экран Домой»",
    },
    account: {
      title: "Без входа и с аккаунтом", without: "Без входа", with: "С аккаунтом",
      rows: [
        ["Вопросы", "3 на пробу", "новый запас каждый день"],
        ["Картинки", "1 на пробу", "из того же запаса"],
        ["Файлы и большие задания", "нет", "есть"],
        ["История чатов", "только в этом браузере", "на всех устройствах"],
        ["Цена", "бесплатно", "бесплатно, Premium по желанию"],
      ],
      create: "Создать аккаунт",
    },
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
    nav: { features: "Features", apps: "Apps", faq: "Questions", open: "Open the chat", signIn: "Sign in" },
    h1: "The AI chat that hands you the finished file",
    lead: "It answers, searches the web, draws, and builds PowerPoint, PDF, Word and Excel files. Start right here, no sign-up.",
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
      money: { sign: "$", scale: 1 / 80, round: 100 },
    },
    features: {
      title: "What you get",
      groups: [
        { name: "Working with AI", items: [
          { name: "Documents", text: "Slides, PDF, Word and Excel from one message, several at once if you like. Send a file and it will read and rework it." },
          { name: "Long jobs", text: "They run on the server while you are busy. Close the page: the result comes to your chat." },
          { name: "Search", text: "Fresh answers with links to the pages they came from." },
          { name: "Pictures", text: "Several models to choose from. Ask for changes to a finished picture." },
          { name: "Voice", text: "Dictate a question, listen to the answer, or talk to the AI live." },
          { name: "Your own key", text: "Any OpenAI-compatible address works, for long jobs and files too." },
        ] },
        { name: "People", items: [
          { name: "Messages", text: "Direct chats, groups, voice notes, stickers and files.", slug: "messages" },
          { name: "Feed", text: "Posts and replies from people in your circle.", slug: "feed" },
          { name: "Telegram bot", text: "The same AI in the messenger: it searches, draws and makes files." },
        ] },
        { name: "For yourself", items: [
          { name: "Disk", text: "Pictures, documents and everything the AI made, in one place.", slug: "disk" },
          { name: "Books, video and games", text: "A reading room, a video room and a few short games.", slug: "play" },
          { name: "Weather, news, rates", text: "Short, and without leaving for other sites.", slug: "services" },
        ] },
      ],
    },
    apps: {
      title: "Apps", lead: "Chats and files are shared: start on the phone, carry on at the computer.", mine: "For your device", download: "Download", page: "Go to download", version: "version {v}",
      android: "Phones and tablets", windows: "64-bit, updates itself", linux: "deb for Ubuntu, Debian and Mint, rpm for Fedora and openSUSE",
      iphone: "Installed from Safari", iphoneSteps: "Share, then Add to Home Screen",
    },
    account: {
      title: "Without signing in, and with an account", without: "Without signing in", with: "With an account",
      rows: [
        ["Questions", "3 to try", "a new allowance every day"],
        ["Pictures", "1 to try", "from the same allowance"],
        ["Files and long jobs", "no", "yes"],
        ["Chat history", "in this browser only", "on all devices"],
        ["Price", "free", "free, Premium if you want it"],
      ],
      create: "Create an account",
    },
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
    nav: { features: "Мүмкіндіктер", apps: "Қолданбалар", faq: "Сұрақтар", open: "Чатты ашу", signIn: "Кіру" },
    h1: "Істі дайын файлға дейін жеткізетін ЖИ чаты",
    lead: "Жауап береді, интернеттен іздейді, сурет салады, PowerPoint, PDF, Word және Excel файлдарын жинайды. Тіркелмей-ақ осы жерден бастаңыз.",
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
      money: { sign: "₸", scale: 5.5, round: 50_000 },
    },
    features: {
      title: "Мұнда не бар",
      groups: [
        { name: "ЖИ-мен жұмыс", items: [
          { name: "Құжаттар", text: "Бір хабарламамен презентация, PDF, Word және Excel, бірден бірнешеуі де болады. Жіберген файлды оқып, қайта жасайды." },
          { name: "Үлкен тапсырмалар", text: "Сіз бос болмағанда серверде орындалады. Бетті жаба беріңіз: нәтиже чатқа келеді." },
          { name: "Іздеу", text: "Дереккөз беттеріне сілтемесі бар жаңа жауаптар." },
          { name: "Суреттер", text: "Таңдауға бірнеше модель бар. Дайын суретті түзетуді сұрауға болады." },
          { name: "Дауыс", text: "Сұрақты айтып жаздырыңыз, жауапты тыңдаңыз немесе ЖИ-мен тікелей сөйлесіңіз." },
          { name: "Өз кілтіңіз", text: "OpenAI-үйлесімді кез келген мекенжай жарайды. Тапсырмалар мен файлдар онымен де істейді." },
        ] },
        { name: "Адамдар", items: [
          { name: "Хабарламалар", text: "Жеке чаттар, топтар, дауыс хабарлары, стикерлер және файлдар.", slug: "messages" },
          { name: "Таспа", text: "Шеңберіңіздегі адамдардың жазбалары мен жауаптары.", slug: "feed" },
          { name: "Telegram боты", text: "Мессенджердегі сол ЖИ: іздейді, салады, файл жасайды." },
        ] },
        { name: "Өзіңіз үшін", items: [
          { name: "Диск", text: "Суреттер, құжаттар және ЖИ жасағанның бәрі бір жерде.", slug: "disk" },
          { name: "Кітап, бейне және ойын", text: "Оқу залы, көру залы және бірнеше қысқа ойын.", slug: "play" },
          { name: "Ауа райы, жаңалық, бағам", text: "Қысқа әрі басқа сайтқа өтпей-ақ.", slug: "services" },
        ] },
      ],
    },
    apps: {
      title: "Қолданбалар", lead: "Чаттар мен файлдар ортақ: телефонда бастап, компьютерде жалғастырыңыз.", mine: "Сіздің құрылғыңызға", download: "Жүктеу", page: "Жүктеу бетіне", version: "нұсқа {v}",
      android: "Телефондар мен планшеттер", windows: "64-бит, өзі жаңарады", linux: "Ubuntu, Debian, Mint үшін deb, Fedora мен openSUSE үшін rpm",
      iphone: "Safari арқылы орнатылады", iphoneSteps: "«Бөлісу», содан кейін «Үй экранына»",
    },
    account: {
      title: "Кірмей және аккаунтпен", without: "Кірмей", with: "Аккаунтпен",
      rows: [
        ["Сұрақтар", "сынауға 3", "күн сайын жаңа қор"],
        ["Суреттер", "сынауға 1", "сол қордан"],
        ["Файлдар мен үлкен тапсырмалар", "жоқ", "бар"],
        ["Чат тарихы", "тек осы браузерде", "барлық құрылғыда"],
        ["Бағасы", "тегін", "тегін, қаласаңыз Premium"],
      ],
      create: "Аккаунт ашу",
    },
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
