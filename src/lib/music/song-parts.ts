/** An uploaded song goes to the storage in parts of this size. The browser and the server count them the same way. */
export const SONG_PART = 2 * 1024 * 1024;
export const SONG_MAX = 300 * 1024 * 1024;
export const songParts = (size: number) => Math.ceil(size / SONG_PART);
export const partSize = (size: number, index: number) => Math.min(SONG_PART, size - index * SONG_PART);
