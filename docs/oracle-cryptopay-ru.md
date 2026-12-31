# Пополнение через Crypto Pay на сервере сайта

Включено и проверено 31.12.2026. Ключей и кода вебхука в репозитории нет, они только в `/srv/vvvion/.env`.

## Что должно оставаться на месте

1. **`/srv/vvvion/.env`**: `CRYPTOPAY_TOKEN`, `CRYPTOPAY_NETWORK=mainnet`, `CRYPTOPAY_WEBHOOK_SECRET`, `CRYPTOPAY_ENABLED=true`, `PAY_TOPUP=true`. Код вебхука входит в адрес, который вставлен в @CryptoBot: если его поменять, адрес в боте нужно вставить заново. Поэтому выкладка его не создаёт, когда он уже есть.
2. **`/srv/vvvion/compose-oracle.yml`**: у сервиса `web` не должно быть своих строк с этими пятью именами. Значения из `environment:` сильнее `.env`, из-за них сайт не видел ключ.
3. **`/etc/caddy/Caddyfile`**, блок `vvvion.space`: часть между `# BEGIN VVVION CRYPTOPAY` и `# END VVVION CRYPTOPAY`. Она пропускает к сайту `/api/webhooks/cryptopay/*`. Без неё Caddy отвечал 404 и CryptoBot не мог сообщить об оплате. Другие правила 404 рядом не трогаем.

`vps-mobile-backend-caddy.sh` и `caddy-speed.py` переписывают только свои блоки, этот они сохраняют. Проверяет `scripts/oracle-webhook.test.mjs`.

## Проверить и починить

`bash scripts/oracle-webhook.sh` на сервере сайта от root. Он ничего не меняет, если адрес открыт, иначе ставит блок на место, а при сбое возвращает прежний Caddyfile. Хороший ответ: `VVVION_WEBHOOK_READY`.

Запрос на адрес вебхука без подписи: 401 значит, что адрес верный и сайт его знает; 404 значит, что код другой или запрос не дошёл до сайта.

Скрипт выкладки в конце проверяет то же самое и пишет `VVVION_TOPUP_READY` и `VVVION_WEBHOOK_READY`. Если писать новый скрипт выкладки, перенеси эти проверки.
