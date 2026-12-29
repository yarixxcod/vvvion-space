# Публичный API VVVion

Это шлюз к тем же моделям, что уже стоят в каталоге. Отдельного списка моделей нет и своего инференса тоже нет. В запрос не подмешиваются системный промпт каталога, персоны, память и агент: внешний клиент присылает свой текст как есть.

Пока сервис выключен (`api_settings.enabled = false`), обычный запрос на `/v1` отвечает `503`. Админ аккаунта проходит этот замок, чтобы проверить ключ. Плитка «API» в «Сервисах» скрыта у всех, кроме админов.

## Что умеет

- `GET /v1/models`
- `POST /v1/chat/completions` — обычный ответ и поток
- `POST /v1/messages` и `POST /v1/messages/count_tokens` (подсчёт токенов — оценка по длине текста)
- `POST /v1/images/generations` — только `b64_json`, одна картинка, на Диск не сохраняется
- `POST /v1/responses` — урезанный режим без памяти. `previous_response_id` и `store: true` отклоняются. `GET /v1/responses/{id}` не реализован
- `POST /v1/audio/speech` и `GET /v1/audio/voices` — озвучка текста готовым голосом
- `/v1/videos` — видео, см. ниже

Не поддерживаются эмбеддинги, распознавание речи, файлы, батчи и Assistants.

## Видео

Модели и ключи к ним — раздел «Видео и голос» админки. Лимиты моделей общие с Video Studio. Ключ видит только те ролики, что сделаны через API.

| Запрос | Что делает |
|---|---|
| `POST /v1/videos`, `POST /v1/videos/generations` | новое видео из слов, кадров и образцов |
| `POST /v1/videos/{id}/remix`, `/v1/videos/{id}/edits`, `POST /v1/videos/edits` | изменить готовое |
| `POST /v1/videos/{id}/extensions`, `POST /v1/videos/extensions` | продолжить готовое |
| `POST /v1/videos/storyboards` | сцены одна за другой: `scenes`, `linked` |
| `GET /v1/videos` | список: `limit`, `after`, `order`, `storyboard` |
| `GET /v1/videos/{id}` | состояние; `?wait=60` держит ответ до готовности |
| `GET /v1/videos/{id}/content` | файл MP4, понимает `Range`; `?variant=thumbnail` — обложка |
| `DELETE /v1/videos/{id}` | удалить |
| `GET /v1/videos/models` | длина, стороны, качество и умения каждой модели |
| `GET /v1/videos/presets` | приёмы камеры, света и монтажа для `presets` |

Поля нового видео (в скобках — другие имена, которые тоже понимаются): `model`, `prompt`, `seconds` (`duration`), `size` или `aspect_ratio` + `resolution`, `input_reference` (`image`, `image_url`, `first_frame`, `start_image`), `last_frame` (`end_image`, `image_tail`), `reference_images` (`references`), `negative_prompt`, `seed`, `audio` (`generate_audio`), `presets` (`camera`), `wait`. Картинка — адрес https, `data:` или файл формы `multipart/form-data`.

Состояния: `queued` → `in_progress` → `completed` или `failed`. Когда готово, в `url` лежит ссылка на файл, она открывается без ключа два часа. `progress` — оценка по времени: шлюзы точной доли не сообщают. Если модель чего-то не умеет, запрос отклоняется сразу и попытка не тратится. Другая модель может продолжить ролик по последнему кадру — так работает раскадровка.

### Как ждут ответ сами шлюзы

| Шлюз | Создать | Спросить | Где файл и сколько живёт |
|---|---|---|---|
| xAI | `POST /videos/generations`, `/edits`, `/extensions` | `GET /videos/{request_id}` | `video.url`, временная ссылка |
| OpenAI и совместимые | `POST /videos`, `/edits`, `/extensions` | `GET /videos/{id}` | `GET /videos/{id}/content` с ключом |
| BytePlus Ark (Seedance) | `POST /contents/generations/tasks` | `GET …/tasks/{id}` | `content.video_url`, 24 часа |
| Alibaba DashScope (Wan) | `POST …/video-synthesis`, заголовок `X-DashScope-Async` | `GET /tasks/{id}` | `output.video_url`, 24 часа |
| MiniMax | `POST /v2/video_generation` | `GET /v2/query/video_generation/{id}` | `task.content.url` |
| Kling | `POST /text-to-video/…`, `/image-to-video/…` | `GET /tasks?task_ids=` | в ответе, 30 дней |
| Runway | `POST /v1/…_to_video`, заголовок `X-Runway-Version` | `GET /v1/tasks/{id}` | `output[0]`, 24–48 часов |
| fal | `POST queue.fal.run/{модель}` | `status_url`, затем `response_url` | `video.url` |
| Replicate | `POST /models/{автор}/{модель}/predictions` | `GET /predictions/{id}` | `output`, временная ссылка |
| Higgsfield | `POST /{модель}`, `Key ID:SECRET` | `GET /requests/{id}/status` | `video.url`, 7 дней |

Сервер спрашивает раз в 6 секунд, готовый файл сразу копирует в хранилище сайта, поэтому сроки шлюзов на пользователя не влияют. Через 40 минут без ответа задание считается неудачным.

## Озвучка

`POST /v1/audio/speech`: `input` до 3000 знаков, `voice` — id или имя из `GET /v1/audio/voices`, `response_format` — `mp3`, `opus`, `aac`, `flac`, `wav`, `pcm`, `speed` от 0.8 до 1.2. Голоса дают движки из админки (ElevenLabs, OpenAI-совместимый) и голос, которым сайт читает ответы. Копирование голоса по образцу через API закрыто: согласие владельца голоса подтверждается только на странице.

## Ключи и доступ

Ключ выглядит как `vvvion-sk-` и 43 символа. В базе лежит только sha256. Пользователь видит секрет один раз. Одновременно не больше `max_keys` активных ключей (0 — без потолка) и не больше 10 созданий в час.

Каждый запрос заново проверяет: сервис включён или это админ, ключ, бан, Premium, минутный и суточные лимиты. Сессия сайта на `/v1` не принимается. Ключ не открывает Диск, банк, чат и профиль.

Дневной лимит чата и лимит API не связаны. Небольшой перебор суточных токенов допустим: лимит сравнивается с уже записанной суммой, токены текущего ответа известны только в конце.

По умолчанию: сервис выключен, запросов и токенов в сутки без потолка, 20 картинок в сутки, 30 запросов в минуту, до 16384 токенов в ответе, 5 ключей.

## Ограничения площадки

Тело запроса не больше 4 МБ. Обычный ответ ждёт до 90 секунд, поток и картинка — до 240. Тексты промптов и ответов не пишутся ни в таблицы, ни в логи.

## Как добавить адрес api

1. DNS: A-запись `api` на сервер сайта и блок в Caddyfile.
2. Добавить `api.vvvion.space` в проект как Production-домен и дождаться Valid.
3. В админке открыть раздел API и включить сервис.
4. Проверить: `curl -i https://api.vvvion.space/v1/models` без ключа должен вернуть JSON `401`, а не HTML. Тот же путь уже работает на `https://vvvion.space/v1`.

Корень `api.vvvion.space` ведёт на `/v1/models`: это делает `server/middleware/api-host.ts`.

## Как отозвать ключи

Пользователь отзывает свой ключ в Сервисах → API. Админ в разделе API может отозвать все ключи пользователя по его id. Строка ключа остаётся, секрет по ней больше не проходит.

## Дымовой прогон

`API_BASE` и `API_KEY` задаются в окружении:

```
API_BASE=https://vvvion.space/v1 API_KEY=vvvion-sk-… node scripts/api-smoke.mjs
```

Картинки пропускаются, если не задать `API_SMOKE_IMAGE=1`. Скрипт не входит в `npm test` и не печатает ключ.

Модели чата публикуются по одному стабильному ID из каталога, как в ИИ-чате (например `DeepSeek`). Внутренние имена провайдеров не создают отдельные модели. Запрос начинает с первого провайдера и переходит к следующим при ошибке до выдачи пригодного ответа; неоднозначные старые имена провайдеров отклоняются.
