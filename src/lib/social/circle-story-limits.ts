// Shared by the file picker and the upload endpoint. Keep migration 0091 in sync.
export const STORY_MAX_MIB = 50;
export const STORY_MAX_BYTES = STORY_MAX_MIB * 1024 * 1024;
export const STORY_VIDEO_SECONDS = 120;
export const STORY_READ_TIMEOUT_MS = 120_000;
export const STORY_STORE_TIMEOUT_MS = 60_000;
export const STORY_CLIENT_TIMEOUT_MS = STORY_READ_TIMEOUT_MS + STORY_STORE_TIMEOUT_MS + 20_000;
