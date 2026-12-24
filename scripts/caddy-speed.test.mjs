import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("./caddy-speed.py", import.meta.url));

function stage(config) {
  const dir = mkdtempSync(join(tmpdir(), "caddy-speed-"));
  try {
    writeFileSync(join(dir, "old"), config);
    const ran = spawnSync("python3", ["-I", script, join(dir, "old"), join(dir, "new")], { encoding: "utf8" });
    return { code: ran.status, error: ran.stderr, text: ran.status ? "" : readFileSync(join(dir, "new"), "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const count = (text, part) => text.split(part).length - 1;

test("the site and its mirror get compression and HSTS, other sites stay as they were", () => {
  const other = "api.vvvion.space {\n\trespond 200\n}\n\nbackend.vvvion.space {\n\treverse_proxy 127.0.0.1:18080\n}\n";
  const config = `{\n\temail a@b.c\n}\n\nvvvion.space {\n\treverse_proxy 127.0.0.1:18080\n}\n\nhttps://rus.vvvion.space, www.rus.vvvion.space {\n\treverse_proxy 127.0.0.1:18080\n}\n\n${other}`;
  const first = stage(config);
  assert.equal(first.code, 0, first.error);
  assert.equal(count(first.text, "encode @vvvion_zip"), 2);
  assert.equal(count(first.text, "max-age=2592000"), 2);
  assert.ok(first.text.endsWith(other));
  assert.equal(stage(first.text).text, first.text);
});

test("settings made by hand are not repeated and the five-minute HSTS is replaced", () => {
  const manual = stage('vvvion.space {\n\tencode gzip\n\theader Strict-Transport-Security "max-age=60"\n\treverse_proxy 127.0.0.1:18080\n}\n');
  assert.equal(count(manual.text, "BEGIN VVVION SPEED"), 0);
  const old = stage('vvvion.space {\n\t# BEGIN VVVION MAIN HSTS\n\theader Strict-Transport-Security "max-age=300"\n\t# END VVVION MAIN HSTS\n\treverse_proxy 127.0.0.1:18080\n}\n');
  assert.equal(count(old.text, "Strict-Transport-Security"), 1);
  assert.ok(old.text.includes("2592000"));
});

test("an unfamiliar file is refused", () => {
  assert.notEqual(stage("example.com {\n}\n").code, 0);
  assert.notEqual(stage("vvvion.space {\n}\nvvvion.space:443 {\n}\n").code, 0);
  assert.notEqual(stage("# BEGIN VVVION SPEED\nvvvion.space {\n}\n").code, 0);
});

test("the server script restores the old file when a check fails", () => {
  const sh = readFileSync(new URL("./vps-caddy-speed.sh", import.meta.url), "utf8");
  assert.ok(sh.indexOf("caddy validate") < sh.indexOf('mv -fT -- "$candidate" "$live"'));
  assert.match(sh, /CADDY_ROLLED_BACK/);
});
