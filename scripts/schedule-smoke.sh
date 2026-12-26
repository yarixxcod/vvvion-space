#!/usr/bin/env bash
# CI only: the timers against PostgreSQL, long cache for fonts, and the Caddy step with a real Caddy.
set -Eeuo pipefail
fail() { echo "::error title=Schedule::$*"; docker logs --tail 15 smoke-web 2>&1 | cut -c1-200 | tr '\n' ' ' | sed 's/^/::error title=Site log::/'; exit 1; }
sql() { docker exec -i smoke-db psql -v ON_ERROR_STOP=1 -U vvvion -d vvvion -AtX "$@"; }

[[ $(sql -c 'select count(*) from scheduled_jobs') == 4 ]] || fail 'no job rows'
[[ $(sql -c "select count(*) from scheduled_jobs where name in ('daily','payments-full') and finished_at is not null") == 0 ]] || fail 'daily jobs must not run on deploy'
sql <<'SQL' >/dev/null
insert into "user" (id, name, email, "emailVerified") values ('job-a','A','job-a@example.test',true), ('job-b','B','job-b@example.test',true);
insert into push_tokens (id, user_id, token) values ('job-token','job-a','job-token');
insert into push_settings (user_id) values ('job-a') on conflict do nothing;
insert into calendars (id, user_id, name, color) values ('job-ca','job-a','c','blue'), ('job-cb','job-b','c','blue');
insert into calendar_events (id, calendar_id, user_id, title, starts_at, ends_at) values
  ('job-ea','job-ca','job-a','e', now() + interval '1 hour', now() + interval '2 hours'),
  ('job-eb','job-cb','job-b','e', now() + interval '1 hour', now() + interval '2 hours');
insert into calendar_reminders (id, event_id, minutes_before, remind_in_quiet) values ('job-ra','job-ea',15,true), ('job-rb','job-eb',15,true);
insert into calendar_reminder_queue (id, user_id, event_id, occurrence_at, fire_at) values
  ('due-device','job-a','job-ea', now() + interval '14 minutes', now() - interval '1 minute'),
  ('due-open-tab','job-b','job-eb', now() + interval '14 minutes', now() - interval '1 minute'),
  ('missed-an-hour-ago','job-a','job-ea', now() - interval '1 hour', now() - interval '75 minutes'),
  ('very-old','job-a','job-ea', now() - interval '20 days', now() - interval '20 days');
update scheduled_jobs set started_at = now() - interval '2 days';
SQL
for n in {1..75}; do
  [[ $(sql -c "select count(*) from scheduled_jobs where finished_at is not null and started_at > now() - interval '10 minutes'") == 4 ]] && break
  (( n < 75 )) || fail "jobs did not run: $(sql -c 'select name, finished_at from scheduled_jobs' | tr '\n' ' ')"
  sleep 2
done
[[ $(sql -c 'select count(*) from scheduled_jobs where failed') == 0 ]] || fail "failed: $(sql -c 'select name from scheduled_jobs where failed' | tr '\n' ' ')"
rows=$(sql -c "select id || '=' || status from calendar_reminder_queue where id in ('due-device','due-open-tab','missed-an-hour-ago','very-old') order by id" | tr '\n' ' ')
[[ "$rows" == 'due-device=sent due-open-tab=pending missed-an-hour-ago=pending very-old=canceled ' ]] || fail "queue: $rows"
[[ $(sql -c "select count(*) from calendar_reminder_queue where event_id = 'job-eb' and occurrence_at > now() + interval '50 minutes'") == 1 ]] || fail 'the queue was not extended'
daily=$(sql -c "select started_at from scheduled_jobs where name = 'daily'")
[[ $(docker logs smoke-web 2>&1 | grep -c '\[jobs\] timers are running') -ge 1 ]] || fail 'no line in the log'
docker restart smoke-web >/dev/null
for n in {1..40}; do curl -fsS --max-time 3 http://127.0.0.1:18080/api/health >/dev/null 2>&1 && break; sleep 2; done
sleep 30
[[ $(sql -c "select started_at from scheduled_jobs where name = 'daily'") == "$daily" ]] || fail 'a restart repeated the daily job'
sql -c "delete from \"user\" where id in ('job-a','job-b')" >/dev/null

site=http://127.0.0.1:18080
cache() { curl -sS -o /dev/null -D - "$site$1" | tr -d '\r' | grep -i '^cache-control:' | cut -d' ' -f2- || true; }
font=/fonts/$(basename "$(ls public/fonts/*.woff2 | head -1)")
[[ $(cache "$font") == 'public, max-age=31536000, immutable' ]] || fail "font cache: $(cache "$font")"
[[ $(cache /gifts/cat-v2.webp) == *immutable* ]] || fail "gift cache: $(cache /gifts/cat-v2.webp)"
[[ $(cache /fonts/no-such-font.woff2) != *immutable* ]] || echo '::warning::A missing font gets the long cache'
[[ $(cache /) != *immutable* ]] || fail 'the page itself must not be cached'

# A reply from a phone notification needs an account; a stranger gets nothing.
[[ $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H 'x-vvvion-app: 1' -H "origin: $site" -H 'idempotency-key: smoke-reply-1' -d '{"url":"/messages/room-12345","text":"hi"}' "$site/api/mobile/v1/reply") == 401 ]] || fail 'reply without an account'

# The runner keeps its own service on 127.0.0.2:443, so the test listens on one address only.
work=$(mktemp -d)
printf '{\n\tdefault_bind 127.0.0.1\n\tlocal_certs\n\tskip_install_trust\n}\n\nvvvion.space {\n\treverse_proxy 127.0.0.1:18080\n}\n\nrus.vvvion.space {\n\treverse_proxy 127.0.0.1:18080\n}\n' > "$work/old"
python3 -I scripts/caddy-speed.py "$work/old" "$work/Caddyfile"
docker run --rm -v "$work:/etc/caddy:ro" caddy:2.6 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > "$work/log" 2>&1 || fail "Caddy 2.6: $(tail -c 400 "$work/log")"
docker run -d --restart on-failure:20 --name smoke-caddy --network host -v "$work:/etc/caddy:ro" caddy:2 >/dev/null
via() { curl --noproxy '*' --resolve "$1:443:127.0.0.1" -ksS --max-time 15 "${@:3}" "https://$1$2"; }
for n in {1..60}; do
  via vvvion.space /api/health -f >/dev/null 2>&1 && break
  (( n < 60 )) || fail "Caddy did not start: $(sudo ss -ltnp "sport = :443" 2>&1 | tail -1 | cut -c1-200) $(docker logs --tail 40 smoke-caddy 2>&1 | grep -i error | tail -2 | tr '\n' ' ' | cut -c1-600)"
  sleep 1
done
for host in vvvion.space rus.vvvion.space; do
  for kind in gzip zstd; do
    via "$host" '/?lang=ru' -H "Accept-Encoding: $kind" -D "$work/h" -o "$work/page"
    grep -qi "^content-encoding: *$kind" "$work/h" && grep -qi '^strict-transport-security: max-age=2592000' "$work/h" || fail "$host $kind: $(tr '\r\n' '  ' < "$work/h" | cut -c1-500)"
  done
done
css=/assets/$(docker exec smoke-web sh -c 'cd .output/public/assets && ls -S *.css' | sed -n 1p | tr -d '\r')
[[ "$css" == *.css ]] || fail 'no style file in the image'
via vvvion.space "$css" -H 'Accept-Encoding: gzip' -D "$work/h" -o "$work/css"
grep -qi '^content-encoding: *gzip' "$work/h" || fail "css is not compressed: $(tr '\r\n' '  ' < "$work/h" | cut -c1-400)"
curl -fsS "$site$css" -o "$work/plain"
gzip -dc < "$work/css" > "$work/unpacked" || fail "gzip: $(head -c 8 "$work/css" | xxd -p) $(tr '\r\n' '  ' < "$work/h" | cut -c1-400)"
cmp "$work/unpacked" "$work/plain" || fail "css differs: $css $(wc -c < "$work/css") $(wc -c < "$work/unpacked") $(wc -c < "$work/plain") $(cmp "$work/unpacked" "$work/plain" 2>&1 | cut -c1-200)"
echo "::notice title=Compression::css $(wc -c < "$work/plain") -> $(wc -c < "$work/css") bytes"
via vvvion.space /v1/models -H 'Accept-Encoding: gzip' -D "$work/h" -o /dev/null
! grep -qi '^content-encoding:' "$work/h" || fail 'the API must stay untouched'
via vvvion.space "$font" -D "$work/h" -o /dev/null
grep -qi '^cache-control: public, max-age=31536000, immutable' "$work/h" || fail 'font cache through Caddy'
docker rm -f smoke-caddy >/dev/null
