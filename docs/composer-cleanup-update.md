# Композер, меню сообщений и ссылки

Ветка `uiux-polish-3.0.1`, база d1050b5. Без merge в main, миграций и env.

## Этапы и сохранённое поведение

1. Мобильный лист: Модель → Файл/Звонок → Текст/Картинка/Сценарий → Поиск/Мысли/Вопросы → Роли. Роли открываются внутри того же листа, магазин/выбор и оба варианта roleSlot сохранены. Главный экран меню помещается на 390×844 без скролла; длинный каталог ролей может прокручиваться отдельно.
2. Подписи, aria-label, роли и новые сообщения переведены ru/en/kk. Для kk желательна редакторская вычитка носителем.
3. Старый ToolRow удалён. По прямому указанию пользователя убраны все кнопки буфера в ИИ-чате и переписках Круга: сохранены native onPaste, Ctrl+V, системное «Вставить», длинный текст и очередь вложений. Общий конфиг desktop/mobile режимов не введён: сегмент ответа отличается от независимых кнопок ПК, поэтому сохранены прежние обработчики. Цели кнопок не меньше 44px.
4. Ниже 400px «Круг» — иконка. Сохранены aria-label, data-tour/data-site-nav, обработчик, unread, release и circle-glow.
5. Неиспользуемые импортированные вложения удалены без переписывания истории. Сохранён attachments/vvvion-space-2.3.0.apk (имя используется app-release.server.ts), не затронут env.txt из startup.sh. Релизный плагин использует bundled-apk.bin. Существующие docs, examples, Android, workflows, server, .grok и миграции не менялись.

Аудит props Composer: value/onChange, onSend/onStop, onSticker, streaming/disabled/placeholder, imageMode/onImageMode, webMode/onWebMode, scenarioMode/onScenarioMode, files/onFiles, reasoning/onReasoning/reasoningMode, ask/onAsk, modelSlot, roleSlot, roleLabel, endSlot, captureFiles, onCall.

Файл сохраняет очередь, CHAT_FILE_COUNT/MAX, attachLocked и загрузчик. Режимы image/scenario уже взаимоисключаются в studio.send: при image сценарный флаг всегда false. Эта логика не менялась. reasoningMode=never блокирует кнопку; thought из app передаётся прежним способом. MicButton вызывает onCall после удержания 380ms и отпускания; явная кнопка звонка также оставлена. Закрытие листа по фону, Escape, крестику, свайпу, aria dialog и возврат фокуса сохранены. Модель и роли используют прежние слоты.

## Сообщения и ссылки

Кнопки окна ссылки одинакового размера и центрированы. Copy вызывает copyText(URL); системное «Поделиться» вынесено в отдельную кнопку. Служебные подписи меню людей и ИИ не выделяются; окно выделения самого сообщения остаётся доступным. Copy в Круге использует общий Clipboard fallback.

ChatLink применяется к обычному тексту, Markdown и поисковым источникам. Внутренние URL открываются в этой вкладке. Внешние открывают /out с полным адресом, кнопкой назад и пятисекундным отсчётом; после него доступно подтверждение перехода, автоматического перехода нет.

Превью максимум двух ссылок: заголовок, описание, thumbnail; при отказе метаданных остаётся карточка домена. Code-блоки не создают превью. Приватные ссылки VVVion не запрашивают закрытые данные. Сервер использует только HTTPS, DNS/IP pinning через publicFetch на каждом redirect, таймауты, лимиты размера/частоты и кэш. Cookies наружу не пересылаются. HTML и SVG не исполняются; изображения идут через ограниченный прокси. Относительный OG image определяется по конечному URL после redirect.

## Проверки

Предыдущая итерация: typecheck/build:web/tests успешны, ESLint 63 существующих предупреждения. После восстановления кода все проверки запущены заново. Обычный build не используется: он запускает db:migrate, что запрещено задачей.

В браузере ранее проверены ПК и 390×844, ru/en/kk, роли, несовместимость Картинки/Сценария, reasoning=never, Escape/крестик/свайп и возврат фокуса, вставка PNG через Ctrl+V. После восстановления повторно проверены меню 390px и равные кнопки ShareSheet (203×44px, center). Реальные покупки, запись аудио и платные запросы к моделям не запускались.

Локальный browser-smoke требует установленного Chromium; в предыдущем запуске он отсутствовал. Проверка UI выполняется браузером ChatGPT Work, Production проверяется после выпуска. Это ограничение не подменяется успешным smoke.

## Удалённые файлы

Отслеживаемые вложения: 12,055,733 → 2,685,135 байт. Удалено 9,370,598 байт (64 файла).

- `attachments/1000083327.png`
- `attachments/1000083329.png`
- `attachments/1000085175.png`
- `attachments/1000085219.png`
- `attachments/1000085220.png`
- `attachments/1000085243.jpg`
- `attachments/1000085258.png`
- `attachments/1000085264.png`
- `attachments/1000085431.jpg`
- `attachments/1000085432.png`
- `attachments/1000085495.jpg`
- `attachments/1000085500.png`
- `attachments/1000085523.png`
- `attachments/1000085527.png`
- `attachments/1000085528.png`
- `attachments/1000085533.png`
- `attachments/1000085665.png`
- `attachments/1000085669.png`
- `attachments/1000085670.png`
- `attachments/1000085672.png`
- `attachments/1000085679.png`
- `attachments/1000085680.png`
- `attachments/1000085681.png`
- `attachments/1000085721.png`
- `attachments/1000085763.png`
- `attachments/1000085823-2.png`
- `attachments/1000085823.png`
- `attachments/1000085832.png`
- `attachments/1000085865.png`
- `attachments/1000086161.png`
- `attachments/1000086162.png`
- `attachments/1000086166.png`
- `attachments/1000086167.png`
- `attachments/1000086168.png`
- `attachments/1000086169.png`
- `attachments/1000086170.png`
- `attachments/1000086173.png`
- `attachments/1000086177.png`
- `attachments/1000086182.png`
- `attachments/1000086184.png`
- `attachments/1000086253.png`
- `attachments/1000086254.png`
- `attachments/1000086261.png`
- `attachments/1000086265.png`
- `attachments/1000086267.png`
- `attachments/1000086268.png`
- `attachments/1000086301.png`
- `attachments/CLAUDE-SHOP-CRYPTOBOT-RU.md`
- `attachments/CURSOR-APP-2.9.1-RU.md`
- `attachments/CURSOR-APP-BRIDGE-RU-2.md`
- `attachments/CURSOR-APP-BRIDGE-RU.md`
- `attachments/CURSOR-CHAT-UX-2-RU.md`
- `attachments/CURSOR-CHAT-UX-PATCH-RU.md`
- `attachments/CURSOR-CIRCLE-UX-RU.md`
- `attachments/CURSOR-FUNC-PATCH-RU.md`
- `attachments/CURSOR-PATCH-RU.md`
- `attachments/CURSOR-SECURITY-PATCH-RU.md`
- `attachments/Picsart_26-11-09_11-22-48-928.png`
- `attachments/pasted-text-2.txt`
- `attachments/pasted-text-3.txt`
- `attachments/pasted-text-4.txt`
- `attachments/pasted-text-5.txt`
- `attachments/pasted-text.txt`
- `attachments/vvvion-space-2.8.0.apk`
