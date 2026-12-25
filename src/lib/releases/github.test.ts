import assert from "node:assert/strict";
import { test } from "node:test";
import { ANDROID_SIGNER, checkRelease, neededFiles, pickRelease, releaseNotes, type GhRelease } from "./github.ts";

const sum = "a".repeat(64);
const asset = (id: number, name: string, digest = sum) => ({ id, name, size: 5_000_000, digest: `sha256:${digest}`, state: "uploaded" });
const release = (extra: Partial<GhRelease>): GhRelease => ({ tag_name: "x", body: "", draft: false, prerelease: false, published_at: "2026-12-23T15:18:43Z", html_url: "https://github.com/a/b", assets: [], ...extra });
const apk = "VVVion-Space-4.0.4-release-arm64-v8a.apk";
const phone = (extra: Partial<GhRelease> = {}) => release({ tag_name: "android-4.0.4", assets: [asset(1, "APK-PACKAGE.txt"), asset(2, "SHA256SUMS.txt"), asset(3, "SIGNER-SHA256.txt"), asset(4, apk)], ...extra });
const texts = { package: "package: name='space.vvvion.app' versionCode='31' versionName='4.0.4' compileSdkVersion='36'", signer: `${ANDROID_SIGNER}\n`, sums: `${sum}  ${apk}\n` };

test("Android: drafts and test builds stay out, the newest published release wins", () => {
  const old = phone({ tag_name: "old", published_at: "2026-11-01T00:00:00Z" });
  const picked = pickRelease("android", [phone({ draft: true, published_at: null }), old, phone({ prerelease: true, published_at: "2027-01-01T00:00:00Z" }), phone(), release({ tag_name: "notes only", published_at: "2027-02-01T00:00:00Z" })]);
  assert.equal(picked?.tag_name, "android-4.0.4");
  assert.equal(pickRelease("android", []), null);
});

test("an APK is accepted only with its package, signer and checksum", () => {
  const good = checkRelease("android", phone({ body: "## Новое\n- Быстрый запуск\nVerified upgrade from 4.0.2. CI run: https://x\n[force]" }), texts);
  assert.equal(good.version, "4.0.4");
  assert.equal(good.code, 31);
  assert.equal(good.fileName, "vvvion-space-4.0.4.apk");
  assert.equal(good.assetId, 4);
  assert.equal(good.notes, "Новое\n• Быстрый запуск");
  assert.equal(good.force, true);
  assert.throws(() => checkRelease("android", phone(), { ...texts, signer: "b".repeat(64) }), /другим ключом/);
  assert.throws(() => checkRelease("android", phone(), { ...texts, package: texts.package.replace("space.vvvion.app", "evil.app") }), /другого приложения/);
  assert.throws(() => checkRelease("android", phone(), { ...texts, sums: `${"c".repeat(64)}  ${apk}` }), /не совпала/);
  assert.throws(() => neededFiles("android", phone({ assets: [asset(4, apk)] })), /APK-PACKAGE/);
});

test("Windows: the pre-release of a version tag with its updater signature", () => {
  const exe = "VVVion.Space_0.4.4_x64-setup.exe";
  const list = [release({ tag_name: "v0.4.4", prerelease: true, assets: [asset(1, "latest.json"), asset(2, "SHA256SUMS"), asset(3, exe), asset(4, `${exe}.sig`)] }), release({ tag_name: "nightly", prerelease: true, published_at: "2027-01-01T00:00:00Z", assets: [asset(9, "x64-setup.exe")] })];
  const picked = pickRelease("windows", list)!;
  assert.equal(picked.tag_name, "v0.4.4");
  const good = checkRelease("windows", picked, { signature: "c2ln\n", sums: `${sum} *VVVion Space_0.4.4_x64-setup.exe\n` });
  assert.equal(good.version, "0.4.4");
  assert.equal(good.fileName, "vvvion-space-desktop-0.4.4-x64-setup.exe");
  assert.equal(good.signature, "c2ln");
});

test("Linux: both packages with their own signatures and checksums", () => {
  const [deb, rpm] = ["VVVion.Space_0.6.0_amd64.deb", "VVVion.Space-0.6.0-1.x86_64.rpm"];
  const exe = "VVVion.Space_0.6.0_x64-setup.exe";
  const files = [asset(1, "SHA256SUMS"), asset(2, exe), asset(3, `${exe}.sig`), asset(4, deb), asset(5, `${deb}.sig`), asset(6, rpm, "b".repeat(64)), asset(7, `${rpm}.sig`)];
  const both = release({ tag_name: "v0.6.0", assets: files });
  const windowsOnly = release({ tag_name: "v0.7.0", published_at: "2027-01-01T00:00:00Z", assets: files.slice(0, 3) });
  assert.equal(pickRelease("linux", [windowsOnly, both])?.tag_name, "v0.6.0");
  assert.equal(pickRelease("windows", [windowsOnly, both])?.tag_name, "v0.7.0");
  const sums = `${sum}  ${exe}\n${sum}  ${deb}\n${"b".repeat(64)}  ${rpm}\n`;
  const good = checkRelease("linux", both, { signature: "ZGVi\n", rpmSignature: "cnBt\n", sums });
  assert.equal(good.version, "0.6.0");
  assert.deepEqual(good.packages?.map((file) => [file.kind, file.fileName, file.assetId, file.signature]), [
    ["deb", "vvvion-space-desktop-0.6.0-amd64.deb", 4, "ZGVi"],
    ["rpm", "vvvion-space-desktop-0.6.0-x86_64.rpm", 6, "cnBt"],
  ]);
  assert.equal(checkRelease("windows", both, { signature: "c2ln", sums }).fileName, "vvvion-space-desktop-0.6.0-x64-setup.exe");
  assert.throws(() => checkRelease("linux", both, { sums: sums.replaceAll("b".repeat(64), "c".repeat(64)) }), /не совпала/);
  assert.throws(() => neededFiles("linux", release({ tag_name: "v0.6.0", assets: files.slice(0, 5) })), /x86_64.rpm/);
});

test("release notes drop build links", () => {
  assert.equal(releaseNotes("**Full Changelog**: https://github.com/x"), "");
  assert.equal(releaseNotes(null), "");
});
