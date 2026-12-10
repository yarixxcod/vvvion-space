-- Preserve historical published texts and the operator's existing draft edits.
lock table legal_versions in share row exclusive mode;

do $legal_revision$
declare
  revision_id constant text := '70fd4e60-0fde-4ab1-8141-e16d1c166bb9';
  privacy_appendix constant text := $privacy$
<h3>Вход через Google</h3>
<p>На vvvion.space вход через Google необязателен и доступен, когда эта функция включена. При выборе этого способа браузер переходит на сайт Google. Google обрабатывает этот переход по своей <a href="https://policies.google.com/privacy?hl=ru">политике конфиденциальности</a>. VVVion получает уникальный идентификатор аккаунта Google, адрес электронной почты и признак его подтверждения, а также имя, если Google его предоставил. Эти данные нужны для входа, создания аккаунта или привязки входа к уже подтверждённому аккаунту VVVion. VVVion не получает пароль Google, не запрашивает доступ к Gmail или Google Диску и не сохраняет токены доступа Google после проверки.</p>
<p>При регистрации или первой привязке VVVion отправляет одноразовый код на этот адрес через сервис <a href="https://resend.com/legal/privacy-policy">Resend</a>, которому передаются адрес получателя и текст письма для доставки. Код действует не дольше 15 минут. В связанной учётной записи VVVion сохраняется идентификатор Google, необходимый для следующих входов. Этот способ не используется на rus.vvvion.space.</p>
<h3>Яндекс Метрика и выбор аналитики</h3>
<p>На отдельных публичных страницах vvvion.space мы используем Яндекс Метрику для статистики посещений и улучшения сайта только после вашего согласия. Вы можете отказаться или отозвать согласие в <a href="/legal#analytics">настройках аналитики</a>. Отказ не ограничивает доступ к сайту. Выбор сохраняется в вашем браузере.</p>
<p>Яндексу передаются сведения о просмотрах включённых публичных страниц без параметров адреса и фрагментов. При соединении Яндекс может обрабатывать IP-адрес и технические сведения о браузере и устройстве. Счётчик не используется в чате, личном кабинете или на страницах входа. Мы не передаём ему идентификаторы аккаунтов, содержимое сообщений, файлы или значения полей форм. Вебвизор, запись сеансов и анализ форм не используются. Подробнее: <a href="https://yandex.ru/legal/confidential/ru/">политика конфиденциальности Яндекса</a> и <a href="https://yandex.ru/support/metrica/ru/general/cookie-usage">сведения о файлах cookie Метрики</a>.</p>
$privacy$;
  terms_appendix constant text := $terms$
<h3>Вход через Google и аналитика</h3>
<p>Если вход через Google доступен на vvvion.space и вы его выбираете, используйте принадлежащий вам аккаунт Google. Для регистрации или первой привязки потребуется одноразовый код VVVion, отправленный на указанную Google почту. Не передавайте этот код другим. Вход через Google необязателен и не используется на rus.vvvion.space.</p>
<p>Яндекс Метрика используется на отдельных публичных страницах vvvion.space только при отдельном согласии. Принятие этих правил не включает аналитику. Описание данных и настройки выбора доступны в <a href="/legal#privacy">политике конфиденциальности</a>.</p>
$terms$;
begin
  if exists (select 1 from legal_versions where id = revision_id) then
    return;
  end if;
  -- Never publish a default containing placeholder operator/contact details.
  insert into legal_versions (id, privacy_html, terms_html, published_at)
  select revision_id, privacy_html || privacy_appendix,
    terms_html || terms_appendix, clock_timestamp()
  from legal_versions
  where published_at is not null
  order by published_at desc, id desc
  limit 1;

  update legal_versions
  set privacy_html = case when strpos(privacy_html, privacy_appendix) = 0
      then privacy_html || privacy_appendix else privacy_html end,
    terms_html = case when strpos(terms_html, terms_appendix) = 0
      then terms_html || terms_appendix else terms_html end
  where published_at is null;
end;
$legal_revision$;
