import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { forgePath, readForgeFiles, type ForgeFile } from "./forge-project.ts";

const MAX_ARCHIVE = 128_000;
export function exportForgeZip(files: ForgeFile[]) {
  const checked = readForgeFiles(files);
  if (!checked) throw new Error("Invalid project");
  return zipSync(Object.fromEntries(checked.map(({path, content}) => [path, strToU8(content)])), { level: 0 });
}

export function importForgeZip(bytes: Uint8Array) {
  if (bytes.length > MAX_ARCHIVE) return null;
  let count = 0, bytesTotal = 0;
  const seen = new Set<string>();
  try {
    const files = unzipSync(bytes, {filter: entry => {
      if (entry.name.endsWith("/") && entry.originalSize === 0) return false;
      if (++count > 8 || !forgePath(entry.name) || seen.has(entry.name.toLowerCase()) ||
        entry.originalSize > 32_000 || (bytesTotal += entry.originalSize) > 64_000) throw new Error("Invalid archive entry");
      seen.add(entry.name.toLowerCase());
      return true;
    }});
    return readForgeFiles(Object.entries(files).map(([path, bytes]) => ({path, content:strFromU8(bytes)})));
  } catch { return null; }
}
