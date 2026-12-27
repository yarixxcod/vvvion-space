# VVVion Native: мобильный API v1

База: `https://vvvion.space/api/mobile/v1`. При использовании официального
зеркала выполняйте вход и запросы на одном имени сайта. API добавлен отдельно:
`/api/chat`, `/api/models`, `/api/shop/catalog`, `/api/vubli/packages`,
`/api/tips` и `/api/health` остаются совместимыми.

Для автоматического импорта подписки используйте [Connect API v1](mobile-connect-v1.md)
на каноническом `https://vvvion.space`.

## Маршруты

| Экран | Маршрут относительно базы | Доступ / кэш |
|---|---|---|
| Оболочка | GET `/config` | публичный, 60 с; содержит `shell.handshake=mobile/1` |
| Аккаунт | GET `/me` | сессия; не кэшировать |
| Модели | GET `/models` | публичный, 30 с и stale 300 с; `contextKb` в тысячах по 1024 токена, `null` если не подтверждено |
| ИИ-чат | POST `/chat`, POST `/chat/stop` | SSE; не кэшировать; гостевой лимит сайта |
| Лента | GET `/feed?cursor=&limit=20`, POST `/feed/:id/like`, POST `/feed/:id/comments` | сессия; не кэшировать |
| Сервисы | GET `/services?city=&base=RUB` | публичные данные: CDN 600 с; сессия: календарь и город, не кэшировать |
| Магазин | GET `/shop` | публичный каталог и `wallet.balance=null` без входа; с собственным балансом не кэшировать |
| Банк | GET `/bank` | сессия; не кэшировать; только снимок |
| Диск | GET `/disk?path=/` | сессия; не кэшировать; папка `/<id>`, ссылки на существующий ACL-обработчик |
| Хранилище | GET `/storage?place=disk\|mega&folder=`, `?place=find&q=`, `?folders=1`; POST `/storage`, `/storage/upload` | сессия; не кэшировать; файлы отдают `/api/disk/<id>` и `/api/mega/<id>`, миниатюра `?small=1` |
| Читальня | GET `/play/books` | сессия; не кэшировать |
| Виджеты | GET `/apps/widgets` | сессия; не кэшировать |
| Чаты с людьми | GET `/circle/rooms`, `/circle/room?id=&before=&beforeAt=`, `/circle/find?q=&room=`, `/circle/shelf?room=&tab=&before=`, `/circle/peek?id=`, `/circle/link?url=`, `/circle/file?id=`, `/circle/stream?room=`, `/circle/stickers`; POST `/circle/act`, `/circle/ask`, `/circle/upload`, `/circle/sticker?pack=ID` | сессия; не кэшировать |
| История ИИ | GET `/ai/chats`, `/ai/chat?id=`, `/ai/options`, `/ai/task?id=&rev=`; POST `/ai/act` | сессия; не кэшировать |
| Синхронизация | GET `/sync?since=<ISO UTC>` | сессия; не кэшировать |

Публичные GET/HEAD возвращают ETag и 304 без тела при совпадении. Персональный
ETag вычисляется только после проверки сессии; `private, no-store` не меняется.
Доступ к API не определяется User-Agent, а тип клиента можно указать как `VVVionNative/1.0`.
Формат ошибок JSON: `{ "code": "...", "message": "..." }`. Доступно gzip для
достаточно больших ответов по `Accept-Encoding`, SSE не сжимается.
`x-vvvion-ms` измеряет обработку запроса на сервере.

## Вход и очередь запросов

Приложение может открыть существующий `/login` на том же origin. API принимает
Better Auth cookie или `Authorization: Bearer …`; при наличии Bearer cookie
не используется как запасное удостоверение. Заголовок `X-VVVion-App: 1` не
заменяет аутентификацию. Для POST нужен `X-VVVion-App: 1` и допустимый
`Origin` либо `Referer` того же сайта. Указывайте уникальный
`Idempotency-Key` для логической операции, повторно отправляйте тот же ключ
только с тем же телом и контекстом. Лайки принимают явное состояние `liked`,
ответы в ленте — JSON с `text`. Не используйте cookie или ключи в URL.

### Пример до и после

```bash
curl -fsS https://vvvion.space/api/shop/catalog       # старое API по-прежнему работает
curl -fsS https://vvvion.space/api/mobile/v1/config | jq .api
curl -sSI https://vvvion.space/api/mobile/v1/config  # ETag для следующего запроса
curl -i -H 'If-None-Match: W/"ETAG_ИЗ_ОТВЕТА"' https://vvvion.space/api/mobile/v1/config
curl -i https://vvvion.space/api/mobile/v1/me         # без сессии 401 unauthorized
```

Эти примеры используют адрес продакшна после выкладки новой версии. Для
авторизованных команд храните cookie в закрытом локальном файле и указывайте
`curl -b /path/to/private-cookie-jar`, не вставляйте секреты в историю.

### Стриминг

POST `/chat` с моделью из `/models`:

```json
{"kind":"builtin","model":"ID_ИЗ_КАТАЛОГА","messages":[{"role":"user","content":"Привет"}],"stream":true,"timeZone":"Asia/Almaty","chatId":"client-chat-id"}
```

Клиент получает `retry: 3000`, `id:`, события с `delta`, `usage: {in,out}`,
финал `{done:true,messageId}`, и при простое `: ping` каждые 15 с. Дополнительные именованные события SSE:
`step` с полями `id/tool/label/status/detail`, `sources` с `sources/search`,
`image` с `url`. Клиент показывает результат действия по этим событиям
и при повторном подключении использует идентификатор последнего события.

Сервер выбирает инструменты по смыслу диалога. В запросе можно переопределить
настройки `agent: { "autonomy": "auto", "web": true, "image": true, "files": true, "fallback": true }`.
Поиск и генерация включены по умолчанию. Генерация требует аккаунт. Передавайте
`files: true`, если владелец аккаунта разрешил доступ к Диску в интерфейсе.
Для возобновления передайте исходный JSON, тот же `Idempotency-Key`, исходную
сессию или гостевые cookie и последний `Last-Event-ID`. Начинайте новую
генерацию только осознанно и с новым ключом. Остановить активный мобильный
поток можно POST `/chat/stop` с `{"chatId":"client-chat-id"}` и новым ключом
самой операции остановки.

### Вложения и история ИИ-чата

В POST `/chat` можно передать `save: true` вместе с `chatId`: вопрос и ответ
сохраняются в аккаунте и видны на сайте. Ответ получает `messageId` из запроса.
`images` — до 4 картинок `data:image/jpeg|png|webp;base64` для последнего вопроса,
`files` — до 6 id файлов, загруженных через `/circle/upload` со `scope: "chat"`;
текст PDF, Word, Excel, PowerPoint и обычных файлов читает сервер. Тело с картинками —
до 3,4 МБ и только с `Authorization: Bearer`. `/chat/stop` останавливает и сохранённый ответ.

`/ai/act`: `action` = `rename` (`chatId`, `title`), `delete` (`chatId`), `clear`, `persona` (`id`),
`react` (`chatId`, `messageId`, `reaction`: heart/thumbs/laugh/sparkles/wow, `on`),
`delete-message` (`chatId`, `messageId`), `task-stop`, `task-resume` (`id`), `task-answer` (`id`, `questionId`, `choice` или `text`).

### Настройки ответа

`/ai/options` отдаёт то же, что лист «Настройки чата» на сайте: `models` с уровнями
`reasoning`, `images` (модели картинок), `personas` и активную `persona`.
В POST `/chat` можно передать `format`: `image`, `scenario` или `job` (долгое задание
агента), `imageModel`, `reasoning` (`auto` не передаётся в модель), `persona`,
`ask: true` (модель может задать вопрос карточкой) и `trace: true` (присылать ход
рассуждения событиями `reason`). Без `trace` рассуждение не передаётся.
Событие `task {id}` сообщает о задании агента: его план, шаги, вопрос и файлы
читает `/ai/task`; с тем же `rev` ответ — `{same: true}`.

## Чаты с людьми

`/circle/rooms` отдаёт `me`, `rooms`, `friends`, `requests`, `unread`. У комнаты есть
`online`, `mine`, `files`, `saved` (личная комната «Избранное»). `/circle/room` отдаёт
готовые к показу сообщения: `sticker`, `cards`, `ai`, `replyTo`, `reactions`, `files`;
чтение новой страницы отмечает её прочитанной. `stamp=1` возвращает только отпечаток
комнаты для редкого опроса, когда поток недоступен.

`/circle/stream` — SSE: `ready` и `invalidate` без содержимого, после них клиент
запрашивает `/circle/room`. Поток живёт до 55 секунд, затем подключайтесь снова.

`/circle/act`: `send` (`roomId`, `text` или `sticker`, `replyToId`), `place`, `heart`,
`react`, `edit`, `delete`, `hide`, `forward`, `clear`, `open` (`personId`; без него —
«Избранное»), `group`, `rename`, `add`, `remove`, `transfer`, `leave`, `members`,
`friend`, `accept`, `decline`, `unfriend`, `block`, `unblock`, `blocked`, `report`.

`/circle/ask`: `{roomId, question, lang}` — выжимка (пустой вопрос) или ответ о переписке,
`{fileId}` — расшифровка голосового. `/circle/upload` повторяет протокол
`/api/circle-file`: `start`, `chunk` (до 2 МБ, base64), `finish`, `cancel`.

Переписка хранится на сервере и передаётся по TLS. Сквозного шифрования нет, не
показывайте его в интерфейсе.

### Свои стикеры

`/circle/stickers` сначала отдаёт наборы человека (`own: true`, `mine`, `added`,
`author`), затем встроенные. Код своего стикера — `u-<24 hex>`. Новый набор —
`/circle/act` `pack-new` (`title`); картинка — `POST /circle/sticker?pack=ID` телом
файла PNG или WebP до 512 КБ. Ещё действия: `pack-of` (`sticker`), `pack-rename`,
`pack-delete`, `pack-drop-sticker` (`stickerId`), `pack-add`, `pack-remove` (`packId`).

Истории: GET `/circle/stories` отдаёт `{ viewerId, stories: [{ id, author, kind, createdAt, expiresAt, seen }] }`;
POST на тот же адрес публикует фото или видео телом запроса (`content-type` файла, до 50 МБ).
Само фото или видео — GET `/circle/story?id=` с поддержкой Range. Действия `/circle/act`:
`story-view`, `story-views` (для автора), `story-delete`, `story-reply` (`storyId`, `text`).

Лента: GET `/circle/wall` принимает `q`, `sort` (`newest`, `oldest`, `likes`, `replies`), `after`, `before`,
`minLikes`, `liked=1`, `offset` и отдаёт по 15 записей `{ posts, hasMore, nextOffset }`; `id=` открывает запись с
ответами, `sources=book|video|disk|mega` — что можно приложить. Текст записи — либо `text`, либо дерево `nodes`
(`t` — тег, `s` — оформление, `k` — содержимое): HTML уже очищен по правилам сайта. POST на тот же адрес — форма
с полями `body`, `parentId`, `file` (до 10 файлов, вместе до 20 МБ), с той же модерацией, что на сайте.
Действия `/circle/act`: `post-like` (`postId`, `on`), `post-delete`, `post-share`, `post-report` (`reason`,
`comment`), `post-preview` (`text`), `person` (`personId`).

Видеосообщение (кружок) — обычный файл чата с именем `circle-<секунды>.mp4` или `.webm`.
До 30 наборов по 120 стикеров.

## Полосы приложения

С User-Agent `VVVionShell/2` страница оставляет место под шапку и меню, но не рисует
их: состояние лежит JSON в `document.documentElement.dataset.vvBars`, нажатия
приходят событием окна `vv-native-act` с `detail {name, value}`
(`src/lib/native-bars.ts`).

## Синхронизация

Без `since` возвращается начальный снимок. Передавайте в следующий запрос
`now` из предыдущего, не локальные часы. В ленте возвращаются изменившиеся
записи и доступные клиенту удаления. Остальные разделы передаются целиком
только после изменения их содержимого. Отсутствующее поле означает «не
изменилось», а пустой массив — «теперь пусто». При `reset:true` клиент
заменяет снимок; для более ранних записей используйте `nextCursor` ленты.
Если раздел не помещается в лимит 150 КБ, сервер указывает его имя в
`needsFetch`: для `disk`, `bank` и `services` это одноимённый GET, для
`widgets` это `/apps/widgets`. Такая секция не считается обновлённой.
Если в лимит не помещается даже лента, сервер отвечает 413. Истёкшие
отметки синхронизации не имитируют точную дельту.

## Границы первой версии

- Возобновление ответа
  ограничено буфером процесса; после рестарта повтор не запускает
  автоматически новую генерацию. Новое подключение не гарантирует время
  первого токена внешней модели.
- Push не объявляется готовым через mobile config: регистрация устройств и
  получение уведомлений должны быть проверены в самом приложении.
- Для файлов используются URL с авторизацией владельца, без токенов в URL.
  Анонимные подписанные ссылки не выдаются. Не делайте WebView обязательным
  для скачивания: отправляйте ту же сессию через собственный HTTP-клиент.
- В Банк и Диск не добавлены мобильные платежи/управление файлами. Настоящие
  данные отсутствующих внешних источников не подменяются моками.
- Быстрые чтения ограничены таймаутом и могут ответить 503. Универсальной
  очереди `?wait=0` в первую версию не добавляли; не интерпретируйте 503 как
  результат или как `jobId`.

## Проверка и файлы

- `src/routes/api/mobile/v1/` — файловые маршруты TanStack.
- `src/lib/mobile/` и `src/lib/social/widgets.server.ts` — транспорт, проекции и SSE.
- `migrations/0082_mobile_transport.sql`, `0083_mobile_feed_changes.sql` и
  `0084_mobile_chat_keys.sql` — идемпотентность, журнал ленты и курсоры.
- `scripts/mobile-*.test.mjs` — тесты транспорта, доступа, выдачи и SSE;
  `scripts/mobile-http-smoke.mjs` — HTTP-проверка локального Nitro.
- Старый роутер виджетов и серверные методы ленты/книг, банка и сервисов
  вынесены в совместно используемые функции; прежние поля не удалены.

## Отдельный адрес для нативных клиентов

Новый адрес после установки Caddy-конфигурации:
`https://backend.vvvion.space/api/mobile/v1`. Ранее выпущенные клиенты
продолжают обращаться к `https://vvvion.space/api/mobile/v1`; перенаправления нет.
Вход, получение Bearer и выход остаются на каноническом сайте. Не копируйте
сессионную cookie сайта на новый origin. Для персональных запросов на
`backend.vvvion.space` используется существующий `Authorization: Bearer …`,
полученный в штатном потоке входа. Если текущий клиент умеет только передавать
cookie, оставьте его на прежнем адресе.

В POST на новый адрес нативный клиент сохраняет прежние заголовки:
`X-VVVion-App: 1` и `Origin: https://vvvion.space` (не `backend.`);
`Idempotency-Key` обязателен там же, где и до переезда. CORS для браузеров
не добавлен. Гостевые данные чата используют отдельные host-only cookie нового
адреса; объединения с гостевой сессией сайта нет. Не отправляйте Bearer на
другой origin автоматически по ссылкам или редиректам. Ссылки с префиксом
`/api/mobile/v1/` разрешайте относительно мобильного адреса, а прежние
ссылки на книги, файлы и вложения (`/api/books/*`, `/api/disk/*` и т. п.) —
относительно канонического сайта со штатной авторизацией ресурсов.

На новом адресе явно разрешены только 18 маршрутов мобильного v1 и их штатные
методы. На корректном ответе приложение выставляет
`X-VVVion-Mobile-Host: backend.vvvion.space`. Не пропускайте этот заголовок
как доказательство со стороны произвольного upstream: он предназначен для
smoke-проверки собственного развёртывания. Caddy сохраняет `Host: backend.vvvion.space`,
задаёт `X-Forwarded-Host: backend.vvvion.space`, перезаписывает
`X-Forwarded-Proto: https` и настройки клиентского IP, не передаёт
заголовки внутренней подписи зеркала. Если между Caddy и приложением HTTP,
проверяется фактический TCP-пир: loopback или адрес, явно указанный в
`CONNECT_TLS_PROXY_IPS`. Порт приложения не должен быть доступен публично.

## Профиль, настройки и звонки (приложение 4.5.0)

- `GET /account` — профиль целиком: данные, почта, подарки, достижения, Telegram, правила уведомлений, входы, Premium.
- `POST /account` с полем `action`: `name`, `handle`, `facts`, `cities`, `avatar-clear`, `mail-code`, `mail-confirm`, `mail-change`,
  `mail-change-confirm`, `password`, `session-drop`, `session-all`, `telegram-link`, `telegram-unlink`, `push`, `gift-sell`, `delete`.
  Смена почты, пароля и удаление требуют текущий пароль. После `password` и `delete` сессия недействительна.
- `POST /avatar` — JPEG до 140 КБ телом запроса, ответ `{image}`.
- `GET/POST /calls` — звонок один на один. Сервер хранит только состояние и передаёт письма WebRTC (`offer`, `answer`, `ice`, `media`);
  голос и видео идут между устройствами, при закрытых сетях — через ретранслятор (TURN) из админки: «Система» → «Сервер звонков».
  Звонящий может прислать `offer` и адреса ещё во время вызова: вторая сторона получит их сразу после ответа. Если связь пропала,
  новое соединение (`offer` с ICE restart) предлагает только звонящий.
- Push `kind=call` и `kind=call_over` получают только приложения от 4.5.0.
- `POST /chat` принимает `voice: true`: ответ пишется для чтения вслух.
- `GET /login` — документы для регистрации и доступен ли Google; `POST /login` (`reset-code`, `reset`) — новый пароль по коду с почты.
  Вход и регистрация идут на сам сайт: `/api/captcha`, затем `/api/auth/sign-in/email` или `sign-up/email` с заголовком `x-captcha`.
