-- Match STORY_MAX_BYTES (50 MiB) including metadata for private S3 objects.
alter table circle_stories
  drop constraint circle_stories_byte_size_check,
  add constraint circle_stories_byte_size_check check (byte_size between 1 and 52428800);
alter table circle_story_media
  drop constraint circle_story_media_data_check,
  add constraint circle_story_media_data_check check (octet_length(data) between 1 and 52428800);
