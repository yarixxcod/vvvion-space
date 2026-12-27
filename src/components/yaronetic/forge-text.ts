import type { Lang } from "@/lib/i18n";

/** A wish typed next to a Forge artifact, waiting for the workspace to open. */
export const FORGE_TASK_KEY = "vvvion.forge.task";

const ru = {
  late: "Модель не успела за отведённое время. Готовые шаги сохранены.", away: "Страницу можно закрыть: работа идёт на сервере, пришлём уведомление.",
  projects: "Проекты", projectName: "Название проекта", fresh: "Новый проект", recent: "Недавние", showMore: "Ещё", save: "Сохранить", saveCopy: "Сохранить копию", retry: "Повторить",
  info: "Проекты и последние 20 запросов лежат на вашем Диске. Модель получает файлы проекта, поэтому не добавляйте в них пароли и ключи.",
  status: { draft: "", saving: "сохраняется", saved: "сохранено", error: "не сохранено", full: "Диск заполнен", conflict: "изменено в другом окне" },
  disk: { error: "Проект не сохранился на Диск.", full: "На Диске нет места для проекта.", conflict: "Проект изменён в другом окне. Сохраните копию, чтобы ничего не потерять." },
  undo: "Отменить", redo: "Вернуть", more: "Меню", close: "Закрыть", saveHtml: "Скачать одной страницей", saveZip: "Скачать ZIP", import: "Загрузить проект", artifacts: "Все проекты", kept: "Готовое само появляется в Проектах.",
  sections: "Разделы Forge", talk: "Диалог", preview: "Просмотр", code: "Код", changes: "Правки",
  start: "Что соберём?", startHint: "Опишите страницу, игру или инструмент. Результат сразу заработает в просмотре.",
  thinking: "Продумывает", writing: "Пишет файлы", ready: "Правки готовы", look: "Посмотреть", apply: "Применить", reject: "Отклонить",
  page: "Страница", width: "Ширина экрана", sizes: { phone: "Телефон", tablet: "Планшет", desktop: "Компьютер" }, reload: "Запустить заново", expand: "Развернуть", collapse: "Свернуть",
  pageError: "Ошибка на странице.", fix: "Исправить", fixTask: "Исправь ошибку на странице:", noPage: "В проекте нет HTML-страницы. Код открыт во вкладке «Код».",
  files: "Файлы", add: "Новый файл", addDo: "Создать", rename: "Переименовать", remove: "Удалить файл", fileHint: "Например, about.html", find: "Найти", next: "Следующее", replace: "Заменить на", replaceAll: "Заменить все", size: "Занято в проекте",
  limit: `Не поместилось: до 20 файлов, 24 000 знаков в файле и 60 000 в проекте. Имя файла без пробелов, с расширением.`,
  invalid: "Модель ответила не по формату. Повторите запрос или выберите другую модель.", error: "Ответ не пришёл. Повторите запрос.",
  noModels: "Модели для Forge не включены.", modelsFailed: "Список моделей не загрузился.", byHand: "Файлы можно править вручную.", checking: "Модели…",
  task: "Что изменить?", firstTask: "Опишите, что сделать", model: "Модель", way: "Как применять правки", stop: "Остановить", send: "Отправить",
  ways: { now: { name: "Сразу", hint: "Правки применяются сразу, их можно отменить" }, review: { name: "С проверкой", hint: "Сначала показать правки" }, auto: { name: "До готового", hint: "Модель сама доводит большое задание до конца, до 6 запросов подряд" } },
};
type Text = typeof ru;
const en: Text = {
  late: "The model ran out of time. The finished steps are kept.", away: "You can close the page: the work goes on and a notification will tell you.",
  projects: "Projects", projectName: "Project name", fresh: "New project", recent: "Recent", showMore: "More", save: "Save", saveCopy: "Save a copy", retry: "Retry",
  info: "Projects and the last 20 requests are kept on your Disk. The model gets the project files, so keep passwords and keys out of them.",
  status: { draft: "", saving: "saving", saved: "saved", error: "not saved", full: "Disk is full", conflict: "changed in another window" },
  disk: { error: "The project was not saved to the Disk.", full: "There is no room on the Disk for this project.", conflict: "The project was changed in another window. Save a copy to keep everything." },
  undo: "Undo", redo: "Redo", more: "Menu", close: "Close", saveHtml: "Download as one page", saveZip: "Download ZIP", import: "Upload a project", artifacts: "All projects", kept: "Finished work appears in Projects by itself.",
  sections: "Forge sections", talk: "Chat", preview: "Preview", code: "Code", changes: "Changes",
  start: "What shall we build?", startHint: "Describe a page, a game or a tool. The result runs in the preview straight away.",
  thinking: "Thinking it over", writing: "Writing files", ready: "The changes are ready", look: "Review", apply: "Apply", reject: "Reject",
  page: "Page", width: "Screen width", sizes: { phone: "Phone", tablet: "Tablet", desktop: "Computer" }, reload: "Run again", expand: "Expand", collapse: "Collapse",
  pageError: "Page error.", fix: "Fix", fixTask: "Fix this error on the page:", noPage: "This project has no HTML page. The code is in the Code tab.",
  files: "Files", add: "New file", addDo: "Create", rename: "Rename", remove: "Delete file", fileHint: "For example, about.html", find: "Find", next: "Next match", replace: "Replace with", replaceAll: "Replace all", size: "Project space used",
  limit: `It does not fit: up to 20 files, 24,000 characters in a file and 60,000 in a project. File names have an extension and no spaces.`,
  invalid: "The model answered in the wrong format. Try again or choose another model.", error: "No answer came. Try again.",
  noModels: "No models are enabled for Forge.", modelsFailed: "The list of models did not load.", byHand: "You can edit the files by hand.", checking: "Models…",
  task: "What should change?", firstTask: "Describe what to make", model: "Model", way: "How to apply changes", stop: "Stop", send: "Send",
  ways: { now: { name: "At once", hint: "Changes are applied at once and can be undone" }, review: { name: "After review", hint: "Show the changes first" }, auto: { name: "Until ready", hint: "The model finishes a large task by itself, up to 6 requests in a row" } },
};
const kk: Text = {
  late: "Модель берілген уақытта үлгермеді. Дайын қадамдар сақталды.", away: "Бетті жаба аласыз: жұмыс серверде жүреді, хабарландыру келеді.",
  projects: "Жобалар", projectName: "Жоба атауы", fresh: "Жаңа жоба", recent: "Соңғылары", showMore: "Тағы", save: "Сақтау", saveCopy: "Көшірмесін сақтау", retry: "Қайталау",
  info: "Жобалар мен соңғы 20 сұрау Дискіңізде сақталады. Модель жоба файлдарын алады, сондықтан оларға құпиясөз бен кілт қоспаңыз.",
  status: { draft: "", saving: "сақталуда", saved: "сақталды", error: "сақталмады", full: "Диск толды", conflict: "басқа терезеде өзгерді" },
  disk: { error: "Жоба Дискіге сақталмады.", full: "Дискіде жобаға орын жоқ.", conflict: "Жоба басқа терезеде өзгерді. Ештеңе жоғалмауы үшін көшірмесін сақтаңыз." },
  undo: "Болдырмау", redo: "Қайтару", more: "Мәзір", close: "Жабу", saveHtml: "Бір бет етіп жүктеу", saveZip: "ZIP жүктеу", import: "Жоба жүктеп салу", artifacts: "Барлық жоба", kept: "Дайын жұмыс Жобаларда өзі пайда болады.",
  sections: "Forge бөлімдері", talk: "Диалог", preview: "Көру", code: "Код", changes: "Түзетулер",
  start: "Не жасаймыз?", startHint: "Бетті, ойынды немесе құралды сипаттаңыз. Нәтиже бірден көруде іске қосылады.",
  thinking: "Ойластыруда", writing: "Файлдарды жазуда", ready: "Түзетулер дайын", look: "Қарау", apply: "Қолдану", reject: "Қабылдамау",
  page: "Бет", width: "Экран ені", sizes: { phone: "Телефон", tablet: "Планшет", desktop: "Компьютер" }, reload: "Қайта іске қосу", expand: "Жаю", collapse: "Жию",
  pageError: "Беттегі қате.", fix: "Түзету", fixTask: "Беттегі қатені түзет:", noPage: "Жобада HTML бет жоқ. Код «Код» қойындысында.",
  files: "Файлдар", add: "Жаңа файл", addDo: "Жасау", rename: "Атын өзгерту", remove: "Файлды жою", fileHint: "Мысалы, about.html", find: "Іздеу", next: "Келесі", replace: "Ауыстыру", replaceAll: "Бәрін ауыстыру", size: "Жобада толғаны",
  limit: `Сыймады: 20 файлға, файлда 24 000, жобада 60 000 таңбаға дейін. Файл атауы бос орынсыз, кеңейтімімен.`,
  invalid: "Модель дұрыс емес пішімде жауап берді. Қайталаңыз немесе басқа модель таңдаңыз.", error: "Жауап келмеді. Қайталаңыз.",
  noModels: "Forge үшін модельдер қосылмаған.", modelsFailed: "Модельдер тізімі жүктелмеді.", byHand: "Файлдарды қолмен түзетуге болады.", checking: "Модельдер…",
  task: "Нені өзгерту керек?", firstTask: "Не жасау керегін сипаттаңыз", model: "Модель", way: "Түзетулерді қолдану тәсілі", stop: "Тоқтату", send: "Жіберу",
  ways: { now: { name: "Бірден", hint: "Түзетулер бірден қолданылады, болдырмауға болады" }, review: { name: "Тексеріп", hint: "Алдымен түзетулерді көрсету" }, auto: { name: "Дайын болғанша", hint: "Модель үлкен тапсырманы өзі аяқтайды, қатарынан 6 сұрауға дейін" } },
};
export const FORGE_TEXT: Record<Lang, Text> = { ru, en, kk };

export const FORGE_IDEAS: Record<Lang, { name: string; task: string }[]> = {
  ru: [
    { name: "Страница мастера", task: "Сделай страницу парикмахера: услуги с ценами, часы работы и кнопка записи, которая открывает форму на странице." },
    { name: "Мини-игра", task: "Сделай игру «змейка» с управлением пальцем и клавишами, счётом и рестартом." },
    { name: "Калькулятор", task: "Сделай калькулятор ежемесячного платежа: сумма, срок, ставка, график остатка." },
    { name: "Список дел", task: "Сделай список дел: добавить, отметить, удалить, фильтр по готовым." },
  ],
  en: [
    { name: "A page for a master", task: "Make a page for a hairdresser: services with prices, opening hours and a booking button that opens a form on the page." },
    { name: "Mini game", task: "Make a snake game with touch and keyboard control, a score and a restart." },
    { name: "Calculator", task: "Make a monthly payment calculator: amount, term, rate and a chart of the balance." },
    { name: "To-do list", task: "Make a to-do list: add, tick off, delete, filter by finished." },
  ],
  kk: [
    { name: "Шебер беті", task: "Шаштараздың бетін жаса: бағасы бар қызметтер, жұмыс уақыты және беттегі форманы ашатын жазылу түймесі." },
    { name: "Шағын ойын", task: "Саусақпен және пернемен басқарылатын, ұпайы мен қайта бастауы бар «жылан» ойынын жаса." },
    { name: "Калькулятор", task: "Ай сайынғы төлем калькуляторын жаса: сома, мерзім, мөлшерлеме, қалдық графигі." },
    { name: "Істер тізімі", task: "Істер тізімін жаса: қосу, белгілеу, жою, орындалғанын сүзу." },
  ],
};
