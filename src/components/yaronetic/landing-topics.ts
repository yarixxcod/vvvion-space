import type { FaqItem, Lang } from "@/lib/i18n";

export const TOPICS = ["presentations", "images", "documents", "spreadsheets", "telegram"] as const;
export type Topic = (typeof TOPICS)[number];
export const isTopic = (value: string): value is Topic => (TOPICS as readonly string[]).includes(value);

type Part = { name: string; text: string };
export type TopicText = {
  /** Name in lists of links. */
  name: string; title: string; description: string; h1: string; lead: string;
  examples: string[]; steps: [Part, Part, Part]; details: Part[]; faq: FaqItem[];
};

export const TOPIC_LABELS: Record<Lang, { steps: string; details: string; faq: string; other: string; files: string; home: string }> = {
  ru: { steps: "Как это работает", details: "Что важно знать", faq: "Вопросы", other: "Что ещё умеет", files: "Без входа ИИ ответит текстом. Сам файл собирается после бесплатного входа.", home: "Главная" },
  en: { steps: "How it works", details: "Good to know", faq: "Questions", other: "What else it does", files: "Without signing in the AI answers in text. The file itself needs a free account.", home: "Home" },
  kk: { steps: "Қалай жұмыс істейді", details: "Білген жөн", faq: "Сұрақтар", other: "Тағы не істейді", files: "Кірмей ЖИ мәтінмен жауап береді. Файлдың өзі тегін кіргеннен кейін жиналады.", home: "Басты бет" },
};

export const TOPIC_TEXT: Record<Lang, Record<Topic, TopicText>> = {
  ru: {
    presentations: {
      name: "Презентации", title: "Сделать презентацию с ИИ: готовый PowerPoint или PDF", description: "Опишите тему, и ИИ найдёт данные, продумает слайды и отдаст файл PowerPoint или PDF. На русском, без шаблонов и ручной вёрстки.",
      h1: "Презентация с ИИ по одному сообщению", lead: "Напишите тему и для кого она. ИИ соберёт материал, разложит его по слайдам и отдаст файл, который можно править.",
      examples: ["План презентации о кофейне для инвестора, 8 слайдов", "План урока об экологии на 40 минут", "Как начать выступление, чтобы слушали", "Сократи рассказ о проекте до 5 слайдов"],
      steps: [{ name: "Опишите задачу", text: "Тема, слушатели, число слайдов. Можно приложить свой текст или документ." }, { name: "ИИ собирает материал", text: "Ищет свежие данные, сверяет их и составляет план слайдов." }, { name: "Скачайте файл", text: "PowerPoint для правки или PDF для отправки. Можно сразу оба." }],
      details: [{ name: "Правки словами", text: "«Убери третий слайд», «сделай короче», «добавь таблицу цен». Новый файл придёт в тот же чат." }, { name: "Источники", text: "Если данные взяты из интернета, ссылки можно попросить на последний слайд." }, { name: "Несколько форматов", text: "Одной просьбой получаются и слайды, и текст к выступлению в Word." }],
      faq: [{ q: "Откроется ли файл в PowerPoint?", a: "Да. Это обычный файл .pptx, его можно менять в PowerPoint, Google Презентациях и LibreOffice." }, { q: "Сколько слайдов можно сделать?", a: "Столько, сколько попросите. Для выступления на 10 минут обычно хватает 8–12." }, { q: "Это бесплатно?", a: "Да, с бесплатным аккаунтом. Презентация расходует дневной запас запросов." }],
    },
    images: {
      name: "Картинки", title: "Нарисовать картинку по описанию: ИИ на русском", description: "Опишите картинку обычными словами, и ИИ её нарисует. Одна картинка без регистрации, несколько моделей и правки готового изображения.",
      h1: "Картинка по описанию на русском", lead: "Напишите, что должно быть на картинке. Первая рисуется прямо здесь, без регистрации.",
      examples: ["Кот-космонавт на окне, мягкий свет", "Логотип пекарни: колос и солнце", "Горы на рассвете, минимализм", "Открытка на день рождения с пионами"],
      steps: [{ name: "Опишите", text: "Что изображено, в каком стиле, какой свет. Хватит и одной фразы." }, { name: "Подождите немного", text: "Модель рисует картинку, она появится прямо в чате." }, { name: "Поправьте или скачайте", text: "Попросите сменить фон, цвет или детали, потом сохраните себе." }],
      details: [{ name: "Чем точнее, тем лучше", text: "«Кофейня» даст случайный результат. «Кофейня, тёплое дерево, утро, растения» уже близко к задуманному." }, { name: "Разные модели", text: "С аккаунтом модель можно выбрать самому: одни сильнее в фото, другие в рисунке." }, { name: "Всё сохраняется", text: "Готовые картинки лежат на диске аккаунта, их легко найти и отправить." }],
      faq: [{ q: "Можно ли рисовать без регистрации?", a: "Да, одну картинку. Дальше нужен бесплатный аккаунт." }, { q: "Можно изменить готовую картинку?", a: "Да. Пришлите её в чат и напишите, что поменять." }, { q: "Можно использовать картинки в работе?", a: "Обычно да, но это зависит от условий модели и от того, что изображено. Чужие логотипы и лица лучше не просить." }],
    },
    documents: {
      name: "Word и PDF", title: "ИИ для документов: Word и PDF по описанию", description: "Письмо, отчёт, резюме или инструкция: ИИ напишет текст, оформит его и отдаст Word или PDF. Присланный документ прочитает, сократит или переделает.",
      h1: "Документ Word или PDF без возни с оформлением", lead: "Скажите, что за документ нужен. ИИ напишет, расставит заголовки и таблицы и отдаст готовый файл.",
      examples: ["Напиши резюме менеджера по продажам", "Составь письмо поставщику о задержке", "Объясни договор аренды простыми словами", "Что должно быть в техническом задании"],
      steps: [{ name: "Скажите, что нужно", text: "Вид документа, для кого он и что в нём обязательно." }, { name: "Приложите своё", text: "Черновик, PDF или Word. ИИ прочитает и возьмёт факты оттуда." }, { name: "Заберите файл", text: "Word для правки, PDF для печати и отправки." }],
      details: [{ name: "Работа с присланным", text: "Пересказать, перевести, найти условия и сроки, переписать проще." }, { name: "Из одного формата в другой", text: "PDF превращается в Word, текст из чата в PDF." }, { name: "Проверяйте важное", text: "Договоры и заявления перед подписью стоит показать юристу." }],
      faq: [{ q: "Какие файлы можно прислать?", a: "PDF, Word и обычный текст. Скан без текстового слоя читается хуже." }, { q: "Есть ли кириллица и казахские буквы?", a: "Да, в Word и PDF они отображаются правильно." }, { q: "Документ увидит кто-то ещё?", a: "Он доступен в вашем аккаунте. Для ответа текст передаётся модели ИИ, поэтому пароли и данные карт лучше убрать." }],
    },
    spreadsheets: {
      name: "Таблицы Excel", title: "Таблица Excel с формулами с помощью ИИ", description: "Опишите расчёт словами, и ИИ сделает таблицу Excel с формулами: смета, бюджет, план, сравнение цен. Файл можно менять дальше.",
      h1: "Таблица Excel с формулами по описанию", lead: "Скажите, что посчитать. ИИ сделает таблицу, в которой итоги считаются сами.",
      examples: ["Что включить в смету ремонта квартиры", "Объясни функцию ВПР на примере", "Как посчитать наценку и маржу", "Какие колонки нужны для учёта расходов"],
      steps: [{ name: "Опишите расчёт", text: "Какие строки, какие цифры, что должно получиться в итоге." }, { name: "ИИ собирает данные", text: "Ваши числа из сообщения или цены, найденные в интернете." }, { name: "Откройте в Excel", text: "Формулы живые: поменяйте число, и итог пересчитается." }],
      details: [{ name: "Для чего подходит", text: "Сметы, бюджеты, графики платежей, сравнение предложений, списки." }, { name: "Формулы", text: "Суммы, проценты и средние считаются внутри файла, а не вписаны числом." }, { name: "Проверка", text: "Перед тем как платить по расчёту, сверьте исходные цифры и формулы." }],
      faq: [{ q: "Откроется ли файл в Google Таблицах?", a: "Да. Это обычный .xlsx, он открывается в Excel, Google Таблицах и LibreOffice." }, { q: "Можно переделать готовую таблицу?", a: "Скопируйте данные в чат и напишите, что изменить. Получите новый файл." }, { q: "Нужно ли знать формулы?", a: "Нет. Достаточно описать результат словами, а ИИ при желании объяснит каждую формулу." }],
    },
    telegram: {
      name: "ИИ в Telegram", title: "ИИ-бот в Telegram: ответы, картинки и файлы", description: "Бот VVVion Space в Telegram отвечает на вопросы, ищет в интернете, рисует, понимает голосовые и фото, присылает презентации, PDF, Word и Excel.",
      h1: "Тот же ИИ, но в Telegram", lead: "Пишите боту как обычному собеседнику. Он ответит, найдёт, нарисует или пришлёт готовый файл.",
      examples: ["Что умеет бот VVVion в Telegram?", "Придумай поздравление коллеге", "Переведи сообщение на казахский", "Составь список покупок на неделю"],
      steps: [{ name: "Откройте бота", text: "Нажмите «Старт», ничего устанавливать не нужно." }, { name: "Привяжите аккаунт", text: "Тогда запас запросов и файлы будут общими с сайтом." }, { name: "Пишите или говорите", text: "Текст, голосовое или фото с вопросом." }],
      details: [{ name: "Большие задания", text: "Бот показывает шаги, пока работает, и присылает результат сообщением." }, { name: "Голос и фото", text: "Голосовое он расшифрует, фото рассмотрит и ответит по делу." }, { name: "Файлы в чат", text: "Презентация, PDF, Word и Excel приходят прямо в Telegram." }],
      faq: [{ q: "Нужен ли аккаунт на сайте?", a: "Чтобы пользоваться своим запасом запросов и видеть файлы на сайте, привяжите аккаунт. Это бесплатно." }, { q: "Бот видит мои переписки?", a: "Нет. Он получает только то, что вы отправили ему." }, { q: "Чем он отличается от сайта?", a: "ИИ тот же. На сайте удобнее работать с длинными текстами и диском, в Telegram быстрее спросить на ходу." }],
    },
  },
  en: {
    presentations: {
      name: "Presentations", title: "Make a presentation with AI: a ready PowerPoint or PDF", description: "Describe the topic: the AI finds the data, plans the slides and hands you a PowerPoint or PDF file. No templates and no manual layout.",
      h1: "A presentation from one message", lead: "Say what it is about and who it is for. The AI gathers the material, lays it out on slides and gives you a file you can edit.",
      examples: ["Outline an investor deck for a café, 8 slides", "Plan a 40-minute lesson about ecology", "How to open a talk so people listen", "Cut a project story down to 5 slides"],
      steps: [{ name: "Describe the task", text: "Topic, audience, number of slides. Attach your own text if you have it." }, { name: "The AI gathers material", text: "It looks up fresh data, checks it and plans the slides." }, { name: "Download the file", text: "PowerPoint to edit, PDF to send, or both at once." }],
      details: [{ name: "Changes in words", text: "“Drop slide three”, “make it shorter”, “add a price table”. The new file comes to the same chat." }, { name: "Sources", text: "When data comes from the web, ask for the links on the last slide." }, { name: "Several formats", text: "One request can give you the slides and a Word script for the talk." }],
      faq: [{ q: "Will it open in PowerPoint?", a: "Yes. It is a regular .pptx file that you can edit in PowerPoint, Google Slides and LibreOffice." }, { q: "How many slides can it make?", a: "As many as you ask for. A ten-minute talk usually needs 8 to 12." }, { q: "Is it free?", a: "Yes, with a free account. A presentation uses the daily allowance of requests." }],
    },
    images: {
      name: "Pictures", title: "Draw a picture from a description with AI", description: "Describe a picture in plain words and the AI draws it. One picture without signing up, several models, and changes to finished images.",
      h1: "A picture from your description", lead: "Say what should be in it. The first one is drawn right here, no sign-up.",
      examples: ["An astronaut cat on a windowsill, soft light", "A bakery logo: wheat and sun", "Mountains at dawn, minimalist", "A birthday card with peonies"],
      steps: [{ name: "Describe it", text: "What is shown, in what style, in what light. One sentence is enough." }, { name: "Wait a moment", text: "The model draws and the picture appears in the chat." }, { name: "Adjust or download", text: "Ask to change the background, a colour or a detail, then save it." }],
      details: [{ name: "Detail helps", text: "“A café” gives you anything. “A café, warm wood, morning, plants” is close to what you had in mind." }, { name: "Different models", text: "With an account you choose the model: some are better at photos, others at drawing." }, { name: "Everything is kept", text: "Finished pictures stay on your account’s disk, easy to find and send." }],
      faq: [{ q: "Can I draw without an account?", a: "Yes, one picture. After that you need a free account." }, { q: "Can I change a finished picture?", a: "Yes. Send it to the chat and say what to change." }, { q: "Can I use the pictures at work?", a: "Usually yes, but it depends on the model’s terms and on what is shown. Avoid other people’s logos and faces." }],
    },
    documents: {
      name: "Word and PDF", title: "AI for documents: Word and PDF from a description", description: "A letter, report, CV or guide: the AI writes it, formats it and hands you Word or PDF. Send a document and it will read, shorten or rework it.",
      h1: "A Word or PDF document without the formatting", lead: "Say which document you need. The AI writes it, adds headings and tables, and gives you the finished file.",
      examples: ["Write a CV for a sales manager", "Draft a letter to a supplier about a delay", "Explain a rental contract in plain words", "What goes into a project brief"],
      steps: [{ name: "Say what you need", text: "The kind of document, who it is for and what must be in it." }, { name: "Attach your own", text: "A draft, a PDF or a Word file. The AI reads it and takes the facts from there." }, { name: "Take the file", text: "Word to edit, PDF to print and send." }],
      details: [{ name: "Work on what you send", text: "Summarise, translate, find terms and dates, rewrite in simpler words." }, { name: "One format to another", text: "PDF becomes Word, text from the chat becomes PDF." }, { name: "Check what matters", text: "Show contracts and applications to a lawyer before signing." }],
      faq: [{ q: "Which files can I send?", a: "PDF, Word and plain text. Scans without a text layer are harder to read." }, { q: "Do Cyrillic and Kazakh letters work?", a: "Yes, they are shown correctly in both Word and PDF." }, { q: "Will anyone else see the document?", a: "It is available in your account. The text is passed to an AI model to answer you, so take out passwords and card details first." }],
    },
    spreadsheets: {
      name: "Excel spreadsheets", title: "Make an Excel spreadsheet with formulas using AI", description: "Describe a calculation and the AI builds an Excel file with formulas: an estimate, a budget, a plan, a price comparison. Keep editing it afterwards.",
      h1: "An Excel spreadsheet with working formulas", lead: "Say what to work out. The AI builds a table where the totals count themselves.",
      examples: ["What to include in a renovation estimate", "Explain VLOOKUP with an example", "How to work out markup and margin", "Which columns an expense tracker needs"],
      steps: [{ name: "Describe the calculation", text: "Which rows, which numbers, what should come out." }, { name: "The AI gathers data", text: "Your numbers from the message, or prices found on the web." }, { name: "Open it in Excel", text: "The formulas are live: change a number and the total follows." }],
      details: [{ name: "What it is good for", text: "Estimates, budgets, payment schedules, comparing offers, lists." }, { name: "Formulas", text: "Sums, percentages and averages are worked out in the file, not typed in as numbers." }, { name: "Checking", text: "Before paying by a calculation, check the source numbers and the formulas." }],
      faq: [{ q: "Will it open in Google Sheets?", a: "Yes. It is a regular .xlsx file for Excel, Google Sheets and LibreOffice." }, { q: "Can it rework my table?", a: "Paste the data into the chat and say what to change. You get a new file." }, { q: "Do I need to know formulas?", a: "No. Describe the result in words. The AI can explain each formula if you ask." }],
    },
    telegram: {
      name: "AI in Telegram", title: "AI bot for Telegram: answers, pictures and files", description: "The VVVion Space bot answers in Telegram, searches the web, draws, understands voice notes and photos, and sends PowerPoint, PDF, Word and Excel files.",
      h1: "The same AI, in Telegram", lead: "Write to the bot as you would to a person. It answers, looks things up, draws or sends a finished file.",
      examples: ["What can the VVVion Telegram bot do?", "Write a birthday note for a colleague", "Translate a message into Kazakh", "Make a shopping list for the week"],
      steps: [{ name: "Open the bot", text: "Press Start. There is nothing to install." }, { name: "Link your account", text: "Then requests and files are shared with the site." }, { name: "Write or speak", text: "Text, a voice note, or a photo with a question." }],
      details: [{ name: "Long jobs", text: "The bot shows its steps while it works and sends the result as a message." }, { name: "Voice and photos", text: "It transcribes a voice note, looks at a photo and answers to the point." }, { name: "Files in the chat", text: "PowerPoint, PDF, Word and Excel files arrive right in Telegram." }],
      faq: [{ q: "Do I need an account on the site?", a: "Link one to use your own allowance and see the files on the site. It is free." }, { q: "Can the bot read my chats?", a: "No. It gets only what you send to it." }, { q: "How is it different from the site?", a: "The AI is the same. The site is better for long texts and the disk, Telegram is quicker on the go." }],
    },
  },
  kk: {
    presentations: {
      name: "Презентациялар", title: "ЖИ көмегімен презентация жасау: дайын PowerPoint немесе PDF", description: "Тақырыпты жазыңыз: ЖИ дерек тауып, слайдтарды ойластырып, PowerPoint немесе PDF файлын береді. Қазақша, үлгісіз және қолмен безендірусіз.",
      h1: "Бір хабарламамен презентация", lead: "Тақырыбын және кімге арналғанын жазыңыз. ЖИ материал жинап, слайдтарға бөліп, өңдеуге болатын файл береді.",
      examples: ["Инвесторға кофехана презентациясының жоспары, 8 слайд", "Экология туралы 40 минуттық сабақ жоспары", "Сөзді тыңдарман тыңдайтындай қалай бастау керек", "Жоба туралы әңгімені 5 слайдқа қысқарт"],
      steps: [{ name: "Тапсырманы сипаттаңыз", text: "Тақырып, тыңдаушылар, слайд саны. Өз мәтініңізді қоса аласыз." }, { name: "ЖИ материал жинайды", text: "Жаңа деректерді іздейді, салыстырады, слайд жоспарын құрады." }, { name: "Файлды жүктеңіз", text: "Өңдеуге PowerPoint, жіберуге PDF. Екеуін бірден алуға болады." }],
      details: [{ name: "Сөзбен түзету", text: "«Үшінші слайдты алып таста», «қысқарт», «баға кестесін қос». Жаңа файл сол чатқа келеді." }, { name: "Дереккөздер", text: "Дерек интернеттен алынса, сілтемелерді соңғы слайдқа қоюды сұраңыз." }, { name: "Бірнеше формат", text: "Бір сұраумен слайдтар да, Word-тағы сөз мәтіні де дайын болады." }],
      faq: [{ q: "Файл PowerPoint-та ашыла ма?", a: "Иә. Бұл кәдімгі .pptx файлы, оны PowerPoint, Google Slides және LibreOffice-те өңдеуге болады." }, { q: "Неше слайд жасауға болады?", a: "Қанша сұрасаңыз, сонша. 10 минуттық сөзге әдетте 8–12 слайд жетеді." }, { q: "Бұл тегін бе?", a: "Иә, тегін аккаунтпен. Презентация күндік сұрау қорын жұмсайды." }],
    },
    images: {
      name: "Суреттер", title: "Сипаттама бойынша сурет салу: ЖИ қазақша", description: "Суретті қарапайым сөзбен сипаттаңыз, ЖИ салып береді. Бір сурет тіркелусіз, бірнеше модель және дайын суретті түзету.",
      h1: "Сипаттама бойынша сурет", lead: "Суретте не болу керегін жазыңыз. Біріншісі осы жерде тіркелусіз салынады.",
      examples: ["Терезедегі ғарышкер мысық, жұмсақ жарық", "Наубайхана логотипі: масақ пен күн", "Таңғы таулар, минимализм", "Пион гүлдері бар туған күн ашықхаты"],
      steps: [{ name: "Сипаттаңыз", text: "Не бейнеленген, қандай стиль, қандай жарық. Бір сөйлем де жетеді." }, { name: "Сәл күтіңіз", text: "Модель сурет салады, ол чатта пайда болады." }, { name: "Түзетіңіз немесе жүктеңіз", text: "Фонды, түсті не бөлшекті өзгертуді сұрап, өзіңізге сақтаңыз." }],
      details: [{ name: "Неғұрлым нақты болса", text: "«Кофехана» кездейсоқ нәтиже береді. «Кофехана, жылы ағаш, таң, өсімдіктер» ойыңызға жақын шығады." }, { name: "Әртүрлі модельдер", text: "Аккаунтпен модельді өзіңіз таңдайсыз: бірі фотоға, бірі суретке мықты." }, { name: "Бәрі сақталады", text: "Дайын суреттер аккаунт дискісінде тұрады, табу да, жіберу де оңай." }],
      faq: [{ q: "Тіркелмей сурет салуға бола ма?", a: "Иә, бір сурет. Одан кейін тегін аккаунт керек." }, { q: "Дайын суретті өзгертуге бола ма?", a: "Иә. Оны чатқа жіберіп, нені өзгерту керегін жазыңыз." }, { q: "Суреттерді жұмыста қолдануға бола ма?", a: "Әдетте иә, бірақ бұл модель шарттарына және не бейнеленгеніне байланысты. Бөгде логотип пен бет-жүзді сұрамаған жөн." }],
    },
    documents: {
      name: "Word және PDF", title: "Құжаттарға арналған ЖИ: Word және PDF", description: "Хат, есеп, түйіндеме немесе нұсқаулық: ЖИ мәтінін жазып, безендіріп, Word немесе PDF береді. Жіберілген құжатты оқып, қысқартады не қайта жасайды.",
      h1: "Безендіруге әуре болмай Word немесе PDF", lead: "Қандай құжат керегін айтыңыз. ЖИ жазып, тақырыптар мен кестелерді қойып, дайын файл береді.",
      examples: ["Сату менеджерінің түйіндемесін жаз", "Жеткізушіге кідіріс туралы хат құр", "Жалдау шартын қарапайым тілмен түсіндір", "Техникалық тапсырмада не болуы керек"],
      steps: [{ name: "Не керегін айтыңыз", text: "Құжат түрі, кімге арналған және онда не міндетті." }, { name: "Өзіңіздікін қосыңыз", text: "Жоба мәтін, PDF немесе Word. ЖИ оқып, фактілерді содан алады." }, { name: "Файлды алыңыз", text: "Өңдеуге Word, басып шығаруға және жіберуге PDF." }],
      details: [{ name: "Жіберілгенмен жұмыс", text: "Мазмұндау, аудару, шарттар мен мерзімдерді табу, қарапайым етіп қайта жазу." }, { name: "Бір форматтан екіншісіне", text: "PDF Word-қа, чаттағы мәтін PDF-ке айналады." }, { name: "Маңыздысын тексеріңіз", text: "Шарттар мен өтініштерді қол қоймай тұрып заңгерге көрсеткен дұрыс." }],
      faq: [{ q: "Қандай файл жіберуге болады?", a: "PDF, Word және кәдімгі мәтін. Мәтін қабаты жоқ скан нашарлау оқылады." }, { q: "Қазақ әріптері дұрыс шыға ма?", a: "Иә, Word-та да, PDF-те де дұрыс көрінеді." }, { q: "Құжатты басқа біреу көре ме?", a: "Ол сіздің аккаунтыңызда қолжетімді. Жауап беру үшін мәтін ЖИ моделіне беріледі, сондықтан құпиясөз бен карта деректерін алып тастаңыз." }],
    },
    spreadsheets: {
      name: "Excel кестелері", title: "ЖИ көмегімен формуласы бар Excel кестесі", description: "Есепті сөзбен сипаттаңыз, ЖИ формуласы бар Excel кестесін жасайды: смета, бюджет, жоспар, баға салыстыру. Файлды әрі қарай өзгертуге болады.",
      h1: "Сипаттама бойынша формуласы бар Excel кестесі", lead: "Нені есептеу керегін айтыңыз. ЖИ қорытындысы өзі есептелетін кесте жасайды.",
      examples: ["Пәтер жөндеу сметасына не кіреді", "VLOOKUP функциясын мысалмен түсіндір", "Үстеме мен маржаны қалай есептеу керек", "Шығын есебіне қандай бағандар керек"],
      steps: [{ name: "Есепті сипаттаңыз", text: "Қандай жолдар, қандай сандар, соңында не шығуы керек." }, { name: "ЖИ дерек жинайды", text: "Хабарламадағы сандарыңыз немесе интернеттен табылған бағалар." }, { name: "Excel-де ашыңыз", text: "Формулалар тірі: санды өзгертсеңіз, қорытынды қайта есептеледі." }],
      details: [{ name: "Неге жарайды", text: "Смета, бюджет, төлем кестесі, ұсыныстарды салыстыру, тізімдер." }, { name: "Формулалар", text: "Қосынды, пайыз және орташа мән файл ішінде есептеледі, дайын сан болып жазылмайды." }, { name: "Тексеру", text: "Есеп бойынша төлемес бұрын бастапқы сандар мен формулаларды тексеріңіз." }],
      faq: [{ q: "Google Sheets-те ашыла ма?", a: "Иә. Бұл кәдімгі .xlsx, ол Excel, Google Sheets және LibreOffice-те ашылады." }, { q: "Дайын кестені қайта жасауға бола ма?", a: "Деректі чатқа көшіріп, нені өзгерту керегін жазыңыз. Жаңа файл аласыз." }, { q: "Формуланы білу керек пе?", a: "Жоқ. Нәтижені сөзбен сипаттау жеткілікті, қаласаңыз ЖИ әр формуланы түсіндіреді." }],
    },
    telegram: {
      name: "Telegram-дағы ЖИ", title: "Telegram-дағы ЖИ боты: жауап, сурет және файл", description: "VVVion Space боты Telegram-да сұраққа жауап береді, интернеттен іздейді, сурет салады, дауыс пен фотоны түсінеді, PowerPoint, PDF, Word, Excel жібереді.",
      h1: "Сол ЖИ, бірақ Telegram-да", lead: "Ботқа кәдімгі адамға жазғандай жазыңыз. Ол жауап береді, іздейді, сурет салады немесе дайын файл жібереді.",
      examples: ["VVVion Telegram боты не істей алады?", "Әріптеске құттықтау ойлап тап", "Хабарламаны орыс тіліне аудар", "Бір аптаға сатып алу тізімін құр"],
      steps: [{ name: "Ботты ашыңыз", text: "«Старт» басыңыз, ештеңе орнатудың қажеті жоқ." }, { name: "Аккаунтты байланыстырыңыз", text: "Сонда сұрау қоры мен файлдар сайтпен ортақ болады." }, { name: "Жазыңыз немесе айтыңыз", text: "Мәтін, дауыс хабары немесе сұрағы бар фото." }],
      details: [{ name: "Үлкен тапсырмалар", text: "Бот жұмыс кезінде қадамдарын көрсетіп, нәтижесін хабарламамен жібереді." }, { name: "Дауыс пен фото", text: "Дауысты мәтінге айналдырады, фотоны қарап, нақты жауап береді." }, { name: "Файлдар чатқа келеді", text: "PowerPoint, PDF, Word және Excel тікелей Telegram-ға келеді." }],
      faq: [{ q: "Сайтта аккаунт керек пе?", a: "Өз сұрау қорыңызды пайдаланып, файлдарды сайтта көру үшін аккаунтты байланыстырыңыз. Бұл тегін." }, { q: "Бот менің хат-хабарымды көре ме?", a: "Жоқ. Ол тек өзіне жіберген нәрсеңізді алады." }, { q: "Сайттан айырмасы неде?", a: "ЖИ бірдей. Сайтта ұзын мәтін мен дискімен жұмыс ыңғайлы, Telegram-да жолда тез сұрауға болады." }],
    },
  },
};
