import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, zipSync } from "fflate";
import { gather, inPieces, listZip, openEntry, packZip, safePath, zipSize, type ReadPart } from "./zip.ts";

async function* once(...parts: Uint8Array[]) { yield* parts; }
const part = (whole: Uint8Array): ReadPart => (start, end) => once(whole.subarray(start, end + 1));
const text = (value: string) => new TextEncoder().encode(value);

test("the archive has the promised size and other programs open it", async () => {
  const files = [{ path: "Отчёт/план.txt", bytes: text("привет") }, { path: "пусто.txt", bytes: new Uint8Array() }, { path: "b.bin", bytes: new Uint8Array(70_000).map((_, n) => n * 7) }]
    .map((file) => ({ ...file, size: file.bytes.length, open: () => once(file.bytes.subarray(0, 3), file.bytes.subarray(3)) }));
  const whole = await gather(packZip(files));
  assert.equal(whole.length, zipSize(files));
  const seen = unzipSync(new Uint8Array(whole));
  assert.deepEqual(Object.keys(seen), files.map((file) => file.path));
  for (const file of files) assert.deepEqual(Buffer.from(seen[file.path]!), Buffer.from(file.bytes));
  const list = await listZip(whole.length, part(whole));
  assert.deepEqual(await gather(openEntry(list[2]!, part(whole))), Buffer.from(files[2]!.bytes));
});

test("a compressed archive of another program is opened, a cut one is refused", async () => {
  const zip = zipSync({ "папка/a.txt": text("a".repeat(5000)), "папка/": new Uint8Array() });
  const list = await listZip(zip.length, part(zip));
  const file = list.find((entry) => !entry.folder)!;
  assert.equal((await gather(openEntry(file, part(zip)))).toString(), "a".repeat(5000));
  await assert.rejects(gather(openEntry({ ...file, size: 100 }, part(zip))), /повреждён/);
  await assert.rejects(listZip(zip.length - 30, part(zip.subarray(0, -30))), /не ZIP/);
});

test("a file that changed on the way stops the archive", async () => {
  await assert.rejects(gather(packZip([{ path: "a", size: 5, open: () => once(text("abc")) }])), /изменился/);
});

test("paths never lead out and pieces are even", async () => {
  assert.deepEqual(safePath("../../etc/./pass\u0000wd"), ["etc", "passwd"]);
  assert.deepEqual(safePath("C:\\Мои\\файл.txt"), ["C:", "Мои", "файл.txt"]);
  const sizes: number[] = [];
  for await (const piece of inPieces(once(new Uint8Array(5), new Uint8Array(9), new Uint8Array(1)), 6)) sizes.push(piece.length);
  assert.deepEqual(sizes, [6, 6, 3]);
});
