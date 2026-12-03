import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AGENT_SOURCE } from "./mega-agent-source.ts";
import { signMegaBlob } from "./mega-direct.server.ts";

test("MEGA agent integration (Python TLS, capacity, signed routes and CORS)", () => {
  const dir = mkdtempSync(join(tmpdir(), "vvvion-mega-test-"));
  const token = "ab".repeat(24);
  const key = "1".repeat(32);
  const id = "a1234567-1234-1234-1234-123456789abc";
  const signed = signMegaBlob("https://disk.vvvion.space:8742", token, {
    method: "GET", path: `/blob/${key}/${id}`, name: "Диск 🐈.pdf", disposition: "inline", mime: "application/pdf",
  });
  try {
    writeFileSync(join(dir, "agent.py"), AGENT_SOURCE);
    execFileSync("openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1",
      "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
      "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "ignore" });
    const result = spawnSync("python3", ["scripts/mega-agent-unittest.py"], {
      env: { ...process.env, MEGA_TEST_DIR: dir, MEGA_TOKEN: token, MEGA_TEST_URL: signed, MEGA_TEST_ID: id },
      encoding: "utf8", timeout: 25_000,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
