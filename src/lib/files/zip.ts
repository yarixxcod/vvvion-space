import { createInflateRaw } from "node:zlib";
import { Readable } from "node:stream";

/** ZIP without holding files in memory: written as it is read, opened by its list of contents. */
export type ZipSource = { path: string; size: number; open: () => AsyncIterable<Uint8Array> };
export type ZipEntry = { path: string; folder: boolean; size: number; packed: number; method: number; crc: number; at: number };
export type ReadPart = (start: number, end: number) => AsyncIterable<Uint8Array>;

export const ZIP_FILES = 1000;
/** Sizes above this need another version of the format. */
const LIMIT = 0xffffffff;

const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crcOf(bytes: Uint8Array, from: number): number {
  let c = from;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return c;
}

const encoder = new TextEncoder();
/** The size of the archive is known before the first byte: files are kept as they are, photos and music do not get smaller anyway. */
export function zipSize(files: readonly { path: string; size: number }[]): number {
  return files.reduce((sum, file) => sum + 30 + 46 + 16 + 2 * encoder.encode(file.path).length + file.size, 22);
}

function stamp(at: Date): [number, number] {
  return [(at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1), (Math.max(0, at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate()];
}

export async function* packZip(files: readonly ZipSource[], when = new Date()): AsyncGenerator<Uint8Array> {
  const [time, date] = stamp(when);
  const list: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(encoder.encode(file.path));
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0808, 6); // names in UTF-8, the checksum follows the data
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(date, 12);
    head.writeUInt32LE(file.size, 18);
    head.writeUInt32LE(file.size, 22);
    head.writeUInt16LE(name.length, 26);
    yield head;
    yield name;
    let crc = 0xffffffff, got = 0;
    for await (const part of file.open()) {
      got += part.length;
      if (got > file.size) break;
      crc = crcOf(part, crc);
      yield part;
    }
    if (got !== file.size) throw new Error(`Файл «${file.path}» изменился, пока собирался архив`);
    crc = (crc ^ 0xffffffff) >>> 0;
    const tail = Buffer.alloc(16);
    tail.writeUInt32LE(0x08074b50, 0);
    tail.writeUInt32LE(crc, 4);
    tail.writeUInt32LE(file.size, 8);
    tail.writeUInt32LE(file.size, 12);
    yield tail;
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(20, 4);
    row.writeUInt16LE(20, 6);
    row.writeUInt16LE(0x0808, 8);
    row.writeUInt16LE(time, 12);
    row.writeUInt16LE(date, 14);
    row.writeUInt32LE(crc, 16);
    row.writeUInt32LE(file.size, 20);
    row.writeUInt32LE(file.size, 24);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt32LE(offset, 42);
    list.push(row, name);
    offset += 30 + name.length + file.size + 16;
  }
  const contents = Buffer.concat(list);
  yield contents;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(contents.length, 12);
  end.writeUInt32LE(offset, 16);
  yield end;
}

export async function gather(parts: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const all: Uint8Array[] = [];
  for await (const part of parts) all.push(part);
  return Buffer.concat(all);
}

/** Pieces of exactly `size` bytes, the last one shorter. */
export async function* inPieces(parts: AsyncIterable<Uint8Array>, size: number): AsyncGenerator<Buffer> {
  let held: Uint8Array[] = [], length = 0;
  for await (const part of parts) {
    held.push(part);
    length += part.length;
    if (length < size) continue;
    const whole = Buffer.concat(held);
    let at = 0;
    for (; whole.length - at >= size; at += size) yield whole.subarray(at, at + size);
    const rest = whole.subarray(at);
    held = rest.length ? [rest] : [];
    length = rest.length;
  }
  if (length) yield Buffer.concat(held);
}

/** A path of an archive is not trusted: no way up, no root, no control signs. Empty: nothing to save. */
export function safePath(raw: string): string[] {
  return raw.replace(/\\/g, "/").split("/")
    // eslint-disable-next-line no-control-regex -- Control bytes of a foreign archive are dropped on purpose.
    .map((part) => part.replace(/[\u0000-\u001f\u007f]/g, "").trim())
    .filter((part) => part && part !== "." && part !== "..").slice(-12);
}

/** Archives made on Russian Windows keep names in the old encoding of DOS. */
function nameOf(bytes: Buffer, utf8: boolean): string {
  if (!utf8) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("ibm866").decode(bytes); }
  }
  return bytes.toString("utf8");
}

const BROKEN = "Архив повреждён или это не ZIP";
export async function listZip(size: number, read: ReadPart): Promise<ZipEntry[]> {
  if (size < 22) throw new Error(BROKEN);
  const from = Math.max(0, size - 65_557);
  const tail = await gather(read(from, size - 1));
  let at = tail.length - 22;
  while (at >= 0 && tail.readUInt32LE(at) !== 0x06054b50) at -= 1;
  if (at < 0) throw new Error(BROKEN);
  const count = tail.readUInt16LE(at + 10), length = tail.readUInt32LE(at + 12), start = tail.readUInt32LE(at + 16);
  if (count === 0xffff || start === LIMIT) throw new Error("Такой большой архив не распаковать");
  if (count > ZIP_FILES) throw new Error(`В архиве больше ${ZIP_FILES} файлов`);
  if (start + length > size) throw new Error(BROKEN);
  if (!count) return [];
  const rows = start >= from ? tail.subarray(start - from, start - from + length) : await gather(read(start, start + length - 1));
  const list: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > rows.length || rows.readUInt32LE(p) !== 0x02014b50) throw new Error(BROKEN);
    const flags = rows.readUInt16LE(p + 8), named = rows.readUInt16LE(p + 28);
    if (flags & 1) throw new Error("Архив закрыт паролем");
    const path = nameOf(rows.subarray(p + 46, p + 46 + named), Boolean(flags & 0x800));
    const entry = { path, folder: /[/\\]$/.test(path), method: rows.readUInt16LE(p + 10), crc: rows.readUInt32LE(p + 16), packed: rows.readUInt32LE(p + 20), size: rows.readUInt32LE(p + 24), at: rows.readUInt32LE(p + 42) };
    if (entry.size === LIMIT || entry.packed === LIMIT || entry.at === LIMIT) throw new Error("Такой большой архив не распаковать");
    if (entry.at + 30 + entry.packed > size) throw new Error(BROKEN);
    list.push(entry);
    p += 46 + named + rows.readUInt16LE(p + 30) + rows.readUInt16LE(p + 32);
  }
  return list;
}

/** The contents of one file. Never gives more than the archive promised, so a bomb cannot go off. */
export async function* openEntry(entry: ZipEntry, read: ReadPart): AsyncGenerator<Uint8Array> {
  if (entry.method !== 0 && entry.method !== 8) throw new Error("Этот вид сжатия не поддерживается");
  const head = await gather(read(entry.at, entry.at + 29));
  if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) throw new Error(BROKEN);
  const start = entry.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const raw: AsyncIterable<Uint8Array> = entry.packed ? read(start, start + entry.packed - 1) : (async function* () {})();
  const parts: AsyncIterable<Uint8Array> = entry.method === 0 ? raw : Readable.from(raw).compose(createInflateRaw());
  let got = 0, crc = 0xffffffff;
  for await (const part of parts) {
    got += part.length;
    if (got > entry.size) throw new Error(BROKEN);
    crc = crcOf(part, crc);
    yield part;
  }
  if (got !== entry.size || ((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw new Error(BROKEN);
}
