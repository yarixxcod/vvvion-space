-- Keep only opaque story IDs and expiry dates after media is purged. No author,
-- content, audience, or viewer records survive here.
create table circle_story_expiry (
  id uuid primary key,
  expired_at timestamptz not null
);
create index circle_story_expiry_time_idx on circle_story_expiry (expired_at, id);
