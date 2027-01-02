-- One name for every connected catalogue: the table, and the addresses of its songs in lists, listens and queues.
alter table if exists music_yandex rename to music_online;
update music_plays set src = replace(src, '/api/yandex/', '/api/online/') where src like '/api/yandex/%';
update music_list_items set src = replace(src, '/api/yandex/', '/api/online/') where src like '/api/yandex/%';
update music_lists set cover = replace(cover, '/api/yandex/', '/api/online/') where cover like '/api/yandex/%';
update music_now set items = replace(items::text, '/api/yandex/', '/api/online/')::jsonb where items::text like '%/api/yandex/%';
