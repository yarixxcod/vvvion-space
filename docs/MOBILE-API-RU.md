# Мобильный API v1

Все запросы идут на тот же origin, на котором пользователь вошёл в WebView,
например `https://vvvion.space` или `https://rus.vvvion.space`. Используйте
cookie сессии этого origin. Все маршруты поддерживают чтение через GET.
Покупки, оплата и действия с данными открываются в веб-интерфейсе.

| Маршрут | Успешный ответ |
| --- | --- |
| `/api/mobile/v1/config` | `{ minAppVersion, screens: { calendar, conversations, notifications, feed, shop, profile } }` |
| `/api/mobile/v1/conversations` | Страница `{ items, nextCursor }`. Запись содержит `id, title, at, model, preview, pinned`. Поиск `q` ищет по заголовку и тексту сообщений, до 160 символов. `model` может быть `null`. |
| `/api/mobile/v1/notifications` | Страница служебных сообщений VVVion Agent, включая общие объявления. Элемент содержит `id, title, body, at`. |
| `/api/mobile/v1/feed` | Страница видимых постов верхнего уровня. Элемент содержит `id, body, createdAt, author, authorId, authorImage, likes, liked, mine, replies, parentId, files`. Вложение содержит `id, name, mime, size, kind`. |
| `/api/mobile/v1/profile` | `{ id, name, image, vubliBalance }`. `image` может быть `null`. Баланс указан в Вубли. |
| `/api/mobile/v1/shop` | Страница каталога. Элемент содержит `sku, title, price, section, note`. Цена указана в Вубли. |

Календарь использует существующий `GET /api/calendar`. Версия API задаётся
путём `/api/mobile/v1`. Временные поля приходят с указанием часового пояса.

Пример запроса разговоров и ответа

```http
GET /api/mobile/v1/conversations?q=планы&limit=1
```

```json
{
  "items": [
    {
      "id": "a162fa02-5ed3-4db6-877e-f5128cb26201",
      "title": "Планы на выходные",
      "model": "grok",
      "preview": "Давай начнём с маршрута.",
      "at": "2026-12-03 13:25:02.481064+00",
      "pinned": true
    }
  ],
  "nextCursor": null
}
```

Для списков передайте `limit` от 1 до 50, по умолчанию 30. Для следующей
страницы передайте `nextCursor` в параметре `cursor` с тем же поисковым
запросом. `null` означает конец списка. Курсор непрозрачен для клиента.
Диалоги, лента и уведомления идут от новых к старым, каталог идёт по SKU.

## Управление экранами

Серверная переменная `MOBILE_NATIVE_SCREENS` задаёт список включённых экранов
через запятую, например `calendar,conversations`. Уберите имя из переменной,
чтобы выключить экран, и обновите конфигурацию запущенного сервиса. По умолчанию
все флаги выключены. `MOBILE_MIN_APP_VERSION` задаёт минимальную версию в
формате `X.Y.Z`, по умолчанию `3.0.8`.

```json
{
  "minAppVersion": "3.0.8",
  "screens": {
    "calendar": true,
    "conversations": true,
    "notifications": false,
    "feed": false,
    "shop": false,
    "profile": false
  }
}
```

При получении конфига включайте экран, только если его флаг равен `true`
и версия приложения достаточна. При выключенном флаге или ошибке загрузки
открывайте соответствующий веб-раздел. `config` и `shop` используют
`Cache-Control: private, no-cache` и `ETag`. При повторном запросе отправьте
`If-None-Match`. После `304` используйте ранее полученное тело. Остальные
ответы и ошибки используют `Cache-Control: private, no-store`.

## Ошибки

```json
{"code":"unauthorized","message":"Войдите в аккаунт"}
```

Клиент использует `code` для обработки ошибки. `message` предназначен для
отображения.

| HTTP | Код |
| --- | --- |
| 400 | `bad_limit`, `bad_cursor`, `bad_query` |
| 401 | `unauthorized` |
| 403 | `forbidden` |
| 429 | `rate_limited`, с заголовком `Retry-After` |
| 503 | `unavailable` |

Закрепления из веб-сайдбара записываются для сохранённых серверных диалогов.
Закрепления из старого браузерного хранилища переносятся при первом открытии
истории чатов в этом браузере после входа в аккаунт.
