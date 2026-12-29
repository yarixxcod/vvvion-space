# VVVion Voice Studio

`/?place=services&svc=voice`, free for registered accounts. The server does every conversion with ffmpeg: a sample may be any audio or video up to 12 MB, it becomes 24 kHz mono, 3 to 30 seconds.

What it can do: speak a text (up to 3 000 characters), copy a voice by a sample (up to 2 000), keep up to 12 voices per person (`voice_samples`, sealed with `VVVION_CHAT_KEY`), a dialogue of several voices, and through ElevenLabs change the voice of a recording, make sounds, clean a recording and invent a voice by its description. Engines that copy a voice: ElevenLabs, Fish Audio, SiliconFlow (`references` inside the request, nothing is stored there by us), Qwen cloud and the own Qwen worker. Keys are set in the admin panel, Voice Studio. Consent is required by the page and by the server.

Code: `src/lib/voice-studio.server.ts` (entrance), `voice-tools.server.ts` (functions), `voice-library.server.ts` (kept voices), `voice-sound.server.ts` (ffmpeg), `voice-engines.server.ts` (engines). Tests: `scripts/voice-tools.test.mjs`.

The mobile `POST /api/mobile/v1/voice` takes the same bodies: no `mode` for a copy by a sample, or `mode`: `speak`, `sample-add`, `sample-name`, `sample-drop`, `sample`, `talk`, `change`, `sound`, `clean`, `design`.

Fish Audio offers `s3-pro-free` for testing/development, but its [terms for hosted voice-cloning apps](https://fish.audio/text-to-speech-api/) require separate authorization even if the service is free to users. The Fish option is disabled until you obtain permission to offer it and confirm free-tier eligibility. No fallback to paid models. Get a key from [Fish developer settings](https://fish.audio/app/developers/), and only after the hosted-use approval set:

```
VVVION_FISH_API_KEY=<key>
VVVION_FISH_HOSTED_APPROVED=1
```

Fish uses the official one-shot MessagePack API with `model: s3-pro-free`, no persistent voice model, and requires the exact reference transcript. The browser normalizes WAV/MP3/OGG into 24 kHz mono PCM, validated server-side. Users explicitly select Fish and see its data processing disclosure; no automatic provider switching. Fish might retain data under its own policy, unlike the self-hosted Qwen worker. The open Qwen model avoids a per-request license fee, not the GPU cost. Do not use random public demos as a production API. [Official model documentation](https://github.com/QwenLM/Qwen3-TTS).

## Deploy the private worker (separate GPU host)

Oracle AMD Micro is not an inference host. Use a Linux CUDA GPU machine with sufficient VRAM, Python 3.12 and ffmpeg (libopus enabled). Install a CUDA-compatible PyTorch from its official distribution first, following Qwen's instructions. Then:

```bash
cd voice-worker
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# use a securely shared generated secret (32+ chars); never commit it
read -rsp 'Worker token: ' VVVION_VOICE_WORKER_TOKEN; echo
export VVVION_VOICE_WORKER_TOKEN
python server.py
```

The first startup downloads official model weights (or set `VVVION_QWEN_MODEL` to a reviewed local snapshot); subsequent inference is local. Wait for `VVVION_VOICE_WORKER_READY`. Run under systemd with restart-on-failure, a dedicated account, a pinned dependency environment and restricted filesystem. Bind stays loopback. Set up an HTTPS reverse proxy on the GPU machine with body limit 6 MiB, 125s timeout, no request logging or body retention; restrict network access to Oracle where possible. Do not expose port 8791 directly. Set in VVVion's server environment (web container):

```
VVVION_VOICE_WORKER_URL=https://your-private-worker.example/
VVVION_VOICE_WORKER_TOKEN=<same secure token>
```

Each engine is independently enabled only when its configuration is complete; both are displayed, unavailable engines are disabled. Recreate only the web container after storing them privately and verify status with a registered free account. There is no database migration; uses atomic shared short-window rate buckets (3 requests per user and 12 globally per 10 minutes), worker permits one concurrent inference, no automatic retries. Disable by removing URL. Neither voice samples nor output are stored by VVVion; Qwen worker temporary files are removed. Fish processing is subject to its own privacy terms. Generated audio is returned to the browser for preview/download. Worker sends no audio to third-party providers. Browser may not cancel an already running inference; it still releases the worker slot when finished. This initial integration is not a claim that a GPU/weights have been provisioned.

## Official Qwen cloud API (no GPU host required)

[Alibaba Model Studio](https://modelstudio.console.alibabacloud.com/) — create a Singapore workspace and its API key, review quotas and configure provider-side spend controls. [Pricing](https://www.alibabacloud.com/help/en/model-studio/model-pricing) gives introductory quota for qwen-audio-3.1-tts-flash (then token billing). User-facing service remains free; do not enable a billed account without owner approval.

```
VVVION_QWEN_API_KEY=<Singapore key>
VVVION_QWEN_WORKSPACE=<workspace ID>
VVVION_QWEN_CLOUD_ENABLED=1
```

The server creates a temporary voice via official voice-enrollment API, reads Opus audio via SSE, and attempts deletion in a separately timed finally block even on cancel; if create is uncertain it checks the unique request prefix. Provider retention is not under our control. Use a dedicated workspace, monitor failed cleanup warnings and manually review remaining `qwen-audio-3.1-tts-flash-vv…` voices after server crashes; do not promise instant erasure. No user-selectable URLs or provider secrets. Enable only after publishing privacy disclosures. This is separate from the self-hosted engine.

## Голос в обычном чате (Voice Studio + Chat Voice)

- Микрофон в поле ввода: нажать, продиктовать и остановить запись. Текст из уже настроенной служебной S2T модели добавляется к черновику, не отправляется автоматически. Сама запись не сохраняется; отмена удаляет локальный образец. Удержание кнопки по-прежнему запускает голосовой разговор.
- Настройки ИИ-чата → «Живые голосовые ответы»: персональный переключатель на этом устройстве, выключен до согласия. В короткой обычной беседе модель может предложить синтетическую голосовую реплику; инструкции, код, инструментальные, чувствительные и длинные ответы остаются текстом. При сбое TTS ответ сохраняется текстом. Аудио не проигрывается автоматически.
- Голосовые реплики генерируются через уже настроенную админом TTS модель; сервер преобразует аудио в OGG/Opus, хранит его в обычной квоте Диска владельца, ограничивает частоту (3 за 10 минут на аккаунт, 20 суммарно за 10 минут). Служебные ключи остаются на сервере. Устанавливается FFmpeg без yt-dlp; конвертация ограничена и не запускает пользовательские команды.
- В чате, Круге, Voice Studio и предпросмотре голосовых на Диске используется общий плеер: пауза, позиция, длительность, скорость 1/1,5/2×, реальные пики волны при небольшом аудио, скачивание там, где доступно.
- Для голосового ввода и обычных ответов новых переменных среды не требуется. Отдельный Voice Studio для клонирования голоса по образцу активируется только при наличии разрешённых провайдеров и рабочих ключей, как описано выше.
