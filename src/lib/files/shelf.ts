/** The order of a folder in Storage: the same rules as in the app. */
export type StorageOrder = "new" | "name" | "size" | "kind";
export type StorageSort = "folder" | "picture" | "video" | "sound" | "archive" | "paper";
type Item = { folder: boolean; name: string; size: number; mime: string; at: string | null };

export function sortOf(item: Pick<Item, "folder" | "name" | "mime">): StorageSort {
  if (item.folder) return "folder";
  const name = item.name.toLowerCase();
  if (item.mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|heic|svg|bmp)$/.test(name)) return "picture";
  if (item.mime.startsWith("audio/") || /\.(mp3|ogg|opus|wav|m4a|aac|flac)$/.test(name)) return "sound";
  if (item.mime.startsWith("video/") || /\.(mp4|m4v|webm|mov|mkv)$/.test(name)) return "video";
  return /\.(zip|rar|7z|gz|tar|xz)$/.test(name) ? "archive" : "paper";
}

/** Folders always go first. */
export function arrange<T extends Item>(items: readonly T[], by: StorageOrder, only: "all" | StorageSort): T[] {
  const names = new Intl.Collator(["ru", "en"], { numeric: true, sensitivity: "base" }).compare;
  const rank = (a: T, b: T) => by === "name" ? names(a.name, b.name)
    : by === "size" ? b.size - a.size || names(a.name, b.name)
    : by === "kind" ? sortOf(a).localeCompare(sortOf(b)) || names(a.name, b.name)
    : (b.at ?? "").localeCompare(a.at ?? "");
  return [
    ...items.filter((item) => item.folder).sort((a, b) => names(a.name, b.name)),
    ...items.filter((item) => !item.folder && (only === "all" || sortOf(item) === only)).sort(rank),
  ];
}
