-- Musicians a person has marked with a heart on the card: first in the list and more often in the mix of the day.
create table if not exists music_artist_likes (
  user_id text not null references "user" (id) on delete cascade,
  key text not null,
  added_at timestamptz not null default now(),
  primary key (user_id, key)
);
