import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { certificateInfo, matchesCertificate } from "./mega-tls.server.ts";

test("MEGA pins the leaf certificate DER, including when two certificates have the same name", () => {
  const dir = mkdtempSync(join(tmpdir(), "vvvion-mega-pin-"));
  try {
    const gen = (serial: string) => {
      const cert = join(dir, `${serial}.pem`);
      execFileSync("openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1",
        "-set_serial", serial, "-subj", "/CN=disk.vvvion.space", "-keyout", join(dir, "key.pem"), "-out", cert],
      { stdio: "ignore" });
      return readFileSync(cert, "utf8");
    };
    const first = gen("1");
    const second = gen("2");
    const pin = certificateInfo(first).fingerprint;
    assert.match(pin, /^[a-f0-9]{64}$/);
    assert.equal(matchesCertificate(new X509Certificate(first).raw, pin), true);
    assert.equal(matchesCertificate(new X509Certificate(second).raw, pin), false);
    assert.equal(matchesCertificate(new X509Certificate(first).raw, "ff"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
