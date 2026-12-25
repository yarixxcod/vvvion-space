import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "@/lib/db";
import { desktopBytes, desktopLatest, desktopSignature, desktopUpdate, linuxBytes } from "@/lib/social/desktop-release.server";
import { memoryReleaseStore, releasePrefix, streamObject, streamStoredApk } from "@/lib/social/release-blob.server";
import { RELEASE_CHUNK, cleanSignature, compareSemver, exeName, parseUpdatePath, semverNewer, semverOk, updateWanted, updaterBody, versionDocument } from "@/lib/social/release-rules";

// These tests are about the old uploads; GitHub is not asked.
process.env.VV_NO_OUTBOUND = "1";
const slots = readFileSync(new URL("../../../migrations/0039_app_release_slots.sql", import.meta.url), "utf8");
const desktop = readFileSync(new URL("../../../migrations/0061_desktop_release.sql", import.meta.url), "utf8");
const uploadSessions = readFileSync(new URL("../../../migrations/0069_release_upload_sessions.sql", import.meta.url), "utf8");
const SIG = Buffer.from("untrusted comment: signature from tauri secret key\nRWTTEST\n").toString("base64");

function toSql(pg: PGlite): Sql {
  const run = async <T>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0] || "";
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run<T>(text, values);
  }) as unknown as Sql;
  sql.query = <T>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

async function db() {
  const pg = new PGlite();
  await pg.exec(slots);
  await pg.exec(desktop);
  await pg.exec(uploadSessions);
  await pg.exec(readFileSync(new URL("../../../migrations/0070_release_storage_fallback.sql", import.meta.url), "utf8"));
  return { sql: toSql(pg), close: () => pg.close() };
}

function ask(path: string) {
  return new Request(`https://vvvion.space${path}`);
}

function installer(mark = 0x11) {
  const file = Buffer.alloc(1024 * 1024, mark);
  file[0] = 0x4d;
  file[1] = 0x5a;
  return file;
}

async function store(sql: Sql, blobs: ReturnType<typeof memoryReleaseStore>, version: string, file: Buffer, options: { slot?: number; chunk?: number; fallbackFrom?: number } = {}) {
  const { slot = 1, chunk = RELEASE_CHUNK, fallbackFrom } = options;
  const id = crypto.randomUUID();
  const parts = Math.ceil(file.byteLength / chunk);
  await sql`insert into desktop_release (slot, version_name, file_name, changelog, signature, size, received, next_idx, ready, published_at, upload_id, chunk_bytes, fallback_from)
    values (${slot}, ${version}, ${exeName(version)}, '• Что нового', ${SIG}, ${file.byteLength}, ${file.byteLength}, ${parts}, true, now(), ${id}, ${chunk}, ${fallbackFrom ?? null})`;
  await sql`update desktop_release_pref set active_slot = ${slot}`;
  for (let index = 0; index < parts; index++) {
    const bytes = file.subarray(index * chunk, (index + 1) * chunk);
    if (fallbackFrom === undefined || index < fallbackFrom) await blobs.put(`${releasePrefix("windows", slot, id)}/${index}`, bytes);
    else await sql`insert into release_fallback_chunks (platform, slot, upload_id, part_index, data) values ('windows', ${slot}, ${id}, ${index}, ${bytes})`;
  }
}

test("semver, path and signature rules", () => {
  assert.equal(compareSemver("0.10.0", "0.9.0"), 1);
  assert.equal(compareSemver("0.9.0", "0.10.0"), -1);
  assert.equal(compareSemver("1.2.3", "1.2.3"), 0);
  assert.equal(semverNewer("0.2.0", "0.2.0"), false);
  assert.equal(semverNewer("0.2.0", "0.1.0"), true);
  assert.equal(semverNewer("0.2.0", ""), true);
  assert.equal(semverOk("0.2.0"), true);
  assert.equal(semverOk("abc"), false);
  assert.equal(semverOk("1.2"), false);
  assert.deepEqual(parseUpdatePath("/api/app/desktop/update/windows/x86_64/0.1.0"), { target: "windows", arch: "x86_64", version: "0.1.0" });
  assert.equal(parseUpdatePath("/app/version.json"), null);
  assert.equal(updateWanted({ target: "linux", arch: "x86_64", version: "0.1.0" }), true);
  assert.equal(updateWanted({ target: "darwin", arch: "x86_64", version: "0.1.0" }), false);
  assert.equal(updateWanted({ target: "windows", arch: "aarch64", version: "0.1.0" }), false);
  assert.equal(updateWanted({ target: "windows", arch: "x86_64", version: "abc" }), false);
  assert.equal(updateWanted({ target: "windows", arch: "x86_64", version: "0.1.0" }), true);
  assert.equal(exeName("0.2.0"), "vvvion-space-desktop-0.2.0-x64-setup.exe");
  assert.equal(cleanSignature(SIG), SIG);
  assert.equal(cleanSignature(`  ${SIG}\n`), SIG);
  assert.equal(cleanSignature("untrusted comment: raw"), null);
  assert.equal(cleanSignature("hello"), null);
  assert.equal(cleanSignature(""), null);
  const body = updaterBody({ version: "0.2.0", notes: "• notes", publishedAt: "2026-11-24T07:30:00.000Z", url: "https://vvvion.space/app/desktop/a.exe", signature: SIG });
  assert.equal(body.pub_date, "2026-11-24T07:30:00Z");
  assert.deepEqual(Object.keys(body), ["version", "notes", "pub_date", "url", "signature"]);
});

test("version.json keeps the android field set", () => {
  const doc = versionDocument("https://vvvion.space", {
    versionCode: 6,
    versionName: "2.4.0",
    fileName: "vvvion-space-2.4.0.apk",
    changelog: "hi",
    force: false,
  });
  assert.deepEqual(doc, {
    versionCode: 6,
    versionName: "2.4.0",
    apkUrl: "https://vvvion.space/app/vvvion-space-2.4.0.apk",
    changelog: "hi",
    force: false,
  });
  assert.deepEqual(Object.keys(doc), ["versionCode", "versionName", "apkUrl", "changelog", "force"]);
});

test("an installer uploaded before GitHub keeps updating computers", async () => {
  const { sql, close } = await db();
  try {
    const blobs = memoryReleaseStore();
    const none = await desktopUpdate(sql, ask("/api/app/desktop/update/windows/x86_64/0.1.0"));
    assert.equal(none.status, 204);
    assert.equal((await desktopLatest(sql, ask("/app/desktop/latest"))).status, 404);
    const file = installer();
    await store(sql, blobs, "0.2.0", file);
    assert.equal((await desktopUpdate(sql, ask("/api/app/desktop/update/linux/x86_64/0.1.0?bundle=deb"))).status, 204, "a Windows file never goes to Linux");
    assert.equal((await linuxBytes(ask("/app/desktop/latest.deb"), "latest.deb")).status, 404);
    const update = await desktopUpdate(sql, ask("/api/app/desktop/update/windows/x86_64/0.1.0"));
    assert.equal(update.status, 200);
    const body = await update.json();
    assert.equal(body.version, "0.2.0");
    assert.equal(body.url, "https://vvvion.space/app/desktop/" + exeName("0.2.0"));
    assert.equal(body.signature, SIG);
    assert.equal((await desktopUpdate(sql, ask("/api/app/desktop/update/windows/x86_64/0.2.0"))).status, 204);
    assert.equal((await desktopLatest(sql, ask("/app/desktop/latest"))).headers.get("location"), body.url);
    assert.equal((await (await desktopSignature(sql, ask("/app/desktop/latest.sig"), "latest.sig")).text()).trim(), SIG);
    const whole = await desktopBytes(sql, blobs, ask("/app/desktop/" + exeName("0.2.0")), exeName("0.2.0"));
    assert.deepEqual(Buffer.from(await whole.arrayBuffer()), file);
    assert.equal((await desktopBytes(sql, blobs, ask("/x"), "other.exe")).status, 404);
  } finally {
    await close();
  }
});

test("ranges cross from object storage to the database copy", async () => {
  const { sql, close } = await db();
  try {
    const blobs = memoryReleaseStore();
    const step = 2 * 1024 * 1024;
    const file = Buffer.alloc(step * 2 + 11, 42);
    file.set([77, 90]);
    await store(sql, blobs, "0.4.4", file, { slot: 2, chunk: step, fallbackFrom: 1 });
    assert.equal(blobs.objects.size, 1);
    const name = exeName("0.4.4");
    const response = await desktopBytes(sql, blobs, new Request("https://vvvion.space/app/desktop/" + name, { headers: { Range: `bytes=${step - 2}-${step + 4}` } }), name);
    assert.equal(response.status, 206);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), file.subarray(step - 2, step + 5));
  } finally {
    await close();
  }
});

test("old android chunks and new object storage still serve ranges", async () => {
  const { sql, close } = await db();
  try {
  const apk = Buffer.from([0x50, 0x4b, 3, 4, 9, 8, 7, 6, 5, 4]);
  await sql`
    insert into app_release (slot, version_code, version_name, file_name, changelog, force_update, size, received, next_idx, ready, storage)
    values (1, 6, '2.4.0', 'vvvion-space-2.4.0.apk', 'hi', false, ${apk.byteLength}, ${apk.byteLength}, 1, true, 'db')
  `;
  await sql`
    insert into app_release_chunks (slot, idx, data, bytes)
    values (1, 0, ${apk.toString("base64")}, ${apk.byteLength})
  `;
  const ranged = await streamStoredApk(sql, new Request("https://vvvion.space/app/vvvion-space-2.4.0.apk", { headers: { range: "bytes=0-3" } }), {
    slot: 1,
    file_name: "vvvion-space-2.4.0.apk",
    size: apk.byteLength,
  });
  assert.equal(ranged.status, 206);
  assert.deepEqual([...new Uint8Array(await ranged.arrayBuffer())], [0x50, 0x4b, 3, 4]);
  assert.equal(ranged.headers.get("content-type"), "application/vnd.android.package-archive");
  assert.equal(ranged.headers.get("accept-ranges"), "bytes");

  const store = memoryReleaseStore();
  await store.put("vvvion-releases/android/1/0", apk);
  const object = await streamObject(
    store,
    "vvvion-releases/android/1",
    "vvvion-space-2.4.0.apk",
    apk.byteLength,
    new Request("https://vvvion.space/app/vvvion-space-2.4.0.apk", { headers: { range: "bytes=0-1" } }),
    "application/vnd.android.package-archive",
  );
  assert.equal(object.status, 206);
  assert.deepEqual([...new Uint8Array(await object.arrayBuffer())], [0x50, 0x4b]);
  assert.equal(object.headers.get("content-length"), "2");
  } finally {
    await close();
  }
});
