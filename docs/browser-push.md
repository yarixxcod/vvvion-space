# Уведомления Chrome

Установленное Android-приложение использует существующий Firebase FCM.
Обычный Chrome использует отдельную подписку Web Push с VAPID. Подписка
привязана к HTTPS-адресу, браузеру и текущему сеансу входа. Если пользователь
вышел из аккаунта или сеанс истёк, сервер больше не отправляет ему уведомления.
Без текста сообщений; категории и тихие часы аккаунта сохраняются.
Функция не включает запрос разрешения автоматически. Пользователь нажимает
«Настройки → Уведомления браузера → Включить» и подтверждает запрос Chrome
для этого домена. Основной сайт и региональное зеркало требуют разрешения отдельно.
Windows-оболочка не использует этот браузерный канал.

## Настройка на сервере

1. Примените миграцию `0098_browser_push.sql`.
2. Один раз сгенерируйте пару VAPID. Ниже ключ записывается прямо в закрытый
   `/srv/vvvion/.env` и не выводится в терминал. Пример для одного сервера Oracle:

   ```bash
   (
     set -eu
     umask 077
     cd /srv/vvvion
     if grep -Eq '^WEB_PUSH_(PUBLIC_KEY|PRIVATE_KEY|CONTACT)=' .env; then
       echo 'Настройки WEB_PUSH уже есть. Не перегенерирую ключи.'
       exit 1
     fi
     tmp=$(mktemp)
     trap 'rm -f -- "$tmp"' EXIT
     docker exec vvvion-oracle-web-1 node -e '
       const {createECDH}=require("node:crypto");
       const key=createECDH("prime256v1"); key.generateKeys();
       const raw=key.getPrivateKey();
       const secret=Buffer.concat([Buffer.alloc(32-raw.length),raw]);
       console.log("\nWEB_PUSH_PUBLIC_KEY="+key.getPublicKey().toString("base64url"));
       console.log("WEB_PUSH_PRIVATE_KEY="+secret.toString("base64url"));
       console.log("WEB_PUSH_CONTACT=mailto:vvvion.space@mail.ru");
     ' > "$tmp"
     chmod 600 .env
     cat "$tmp" >> .env
     echo 'VAPID настроен в .env; значения не показаны.'
   )
   ```

3. Передайте все три `WEB_PUSH_*` из файла в среду **веб-контейнера**.
   В репозиторном `docker-compose.yml` они перечислены. Если на сервере
   собственный Compose-конфиг со строгим списком окружения, добавьте имена
   туда. Не добавляйте закрытый ключ в Git, frontend или клиентское приложение.
4. Проверка: войдите в Chrome, включите уведомления, уберите вкладку с переднего
   плана и получите тестовое сообщение от другого тестового аккаунта. Проверьте
   отдельно оба домена и Android. Отправка из сервера требует HTTPS-доступа
   к `fcm.googleapis.com`. При отсутствии ключей UI не просит разрешение и
   не утверждает, что браузерная доставка подключена.

Нельзя менять VAPID-ключи при обычной выкладке: Chrome-подписки рассчитаны
на прежний публичный ключ. Они не связаны с ключами Firebase для Android.
