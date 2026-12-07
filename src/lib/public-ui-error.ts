import type { Lang } from "./i18n.ts";

// Keep this boundary narrow: some RPCs still serialize legacy message strings;
// translate only explicitly known user-visible messages, not arbitrary diagnostics.
const translations = new Map<string, readonly [en: string, kk: string]>([
  ["Круг сейчас недоступен", ["Circle is unavailable right now", "Шеңбер қазір қолжетімсіз"]],
  ["Публикации временно ограничены", ["Posting is temporarily restricted", "Жариялауға уақытша шектеу қойылған"]],
  ["Участник не найден", ["Member not found", "Қатысушы табылмады"]],
  ["Не больше трёх скриншотов", ["Attach up to three screenshots", "Үш скриншотқа дейін тіркеңіз"]],
  ["Скриншот не подошёл", ["Invalid screenshot", "Скриншот жарамсыз"]],
  ["Нужен скриншот png, jpeg или webp до 200 КБ", ["Use a PNG, JPEG or WebP screenshot up to 200 KB", "Көлемі 200 КБ-қа дейінгі PNG, JPEG немесе WebP скриншотын пайдаланыңыз"]],
  ["Обращение не заполнено", ["Fill in the support request", "Қолдау өтінішін толтырыңыз"]],
  ["Обращение не найдено", ["Support request not found", "Қолдау өтініші табылмады"]],
  ["Сообщение пустое", ["The message is empty", "Хабарлама бос"]],
  ["Обращение закрыто. Его можно открыть снова.", ["This request is closed. You can reopen it.", "Өтініш жабық. Оны қайта аша аласыз."]],
  ["Это обращение ещё открыто", ["This request is already open", "Бұл өтініш әлі ашық"]],
  ["Назначать можно только администратора", ["Only administrators can be assigned", "Тек әкімшіні тағайындауға болады"]],
  ["Жалоба уже назначена другому модератору или закрыта", ["Another moderator has been assigned to this report, or it is closed", "Шағым басқа модераторға тағайындалған немесе жабылған"]],
  ["Эта мера не подходит к объекту", ["This action does not apply to the reported item", "Бұл шара шағым нысанына қолданылмайды"]],
  ["У объекта нет автора", ["The reported item has no author", "Шағым нысанының авторы жоқ"]],
  ["Себя ограничить нельзя", ["You cannot restrict yourself", "Өзіңізге шектеу қоя алмайсыз"]],
  ["Администратора ограничить нельзя", ["Administrators cannot be restricted", "Әкімшіге шектеу қоюға болмайды"]],
  ["Решение не найдено", ["Decision not found", "Шешім табылмады"]],
  ["Апелляция уже отправлена", ["An appeal has already been submitted", "Апелляция бұрын жіберілген"]],
  ["Апелляция уже рассмотрена или не найдена", ["The appeal has already been reviewed or was not found", "Апелляция бұрын қаралған немесе табылмады"]],
  ["У этого решения нет действующего ограничения, которое можно снять", ["This decision has no active restriction to lift", "Сол шешім бойынша алып тастайтын белсенді шектеу жоқ"]],
  ["Шаблон не найден", ["Template not found", "Үлгі табылмады"]],
  ["Вход не найден", ["Session not found", "Сеанс табылмады"]],
  ["Сначала подтвердите почту в профиле", ["Verify your email in your profile first", "Алдымен профильде электрондық поштаңызды растаңыз"]],
  ["Такого юзернейма нет", ["Username not found", "Пайдаланушы аты табылмады"]],
  ["Не хватает вублей на этот подарок", ["Not enough Vubli for this gift", "Бұл сыйлыққа Вубли жетпейді"]],
  ["Подарок уже продан или не найден", ["The gift was already sold or could not be found", "Сыйлық бұрын сатылған немесе табылмады"]],
  ["Превышен допустимый баланс", ["The balance limit would be exceeded", "Баланс белгіленген шектен асады"]],
  ["Файл не найден", ["File not found", "Файл табылмады"]],
  ["Этот формат нельзя редактировать", ["This format cannot be edited", "Бұл пішімді өңдеу мүмкін емес"]],
  ["Документ больше 3 МБ", ["The document is larger than 3 MB", "Құжат көлемі 3 МБ-тан асады"]],
  ["Текстовый редактор поддерживает файлы до 1 МБ", ["The text editor supports files up to 1 MB", "Мәтін өңдегіші 1 МБ-қа дейінгі файлдарды қолдайды"]],
  ["Файл изменён в другом окне. Скачайте свою правку и откройте свежую версию.", ["This file changed in another window. Download your edits, then open the latest version.", "Файл басқа терезеде өзгертілді. Өз өңдеулеріңізді жүктеп алып, соңғы нұсқасын ашыңыз."]],
  ["Файл уже изменён. Откройте свежую версию.", ["This file has changed. Open the latest version.", "Файл өзгертілген. Соңғы нұсқасын ашыңыз."]],
  ["Исходный файл уже изменён", ["The original file has changed", "Бастапқы файл өзгертілген"]],
  ["Формат или размер документа не подходит", ["The document format or size is not supported", "Құжат пішімі немесе өлшемі жарамсыз"]],
  ["На диске недостаточно места", ["There is not enough disk space", "Дискіде орын жеткіліксіз"]],
  ["Для Мегадиска файл должен содержать хотя бы один символ", ["Megadisk files must contain at least one character", "Мегадиск файлында кемінде бір таңба болуы керек"]],
  ["Текст не в UTF-8. Сохраните копию в UTF-8 и загрузите заново.", ["This text is not UTF-8. Save a UTF-8 copy and upload it again.", "Мәтін UTF-8 пішімінде емес. Көшірмені UTF-8 пішімінде сақтап, қайта жүктеңіз."]],
  ["Папка не найдена", ["Folder not found", "Қапшық табылмады"]],
  ["Такое имя уже есть", ["This name is already in use", "Мұндай атау бұрыннан бар"]],
  ["В этой папке уже есть такое имя", ["This folder already has an item with that name", "Бұл қапшықта осындай атауы бар элемент бұрыннан бар"]],
  ["Подписка на мегадиск не действует", ["The Megadisk subscription is inactive", "Мегадиск жазылымы белсенді емес"]],
]);

export function localizeKnownUiError(error: unknown, lang: Lang): string | undefined {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const match = translations.get(message);
  return match ? lang === "ru" ? message : match[lang === "en" ? 0 : 1] : undefined;
}
