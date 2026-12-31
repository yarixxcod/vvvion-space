import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const python = (file, mark) => readFileSync(here(file), "utf8").match(new RegExp(`<<'${mark}'\\n([\\s\\S]*?)\\n${mark}\\n`))[1];

test("the address of CryptoBot stays open through every other change of the Caddyfile", () => {
  const dir = mkdtempSync(join(tmpdir(), "caddy-webhook-"));
  let turn = 0;
  const run = (args, input, text) => {
    const [from, to] = [join(dir, `${turn}-a`), join(dir, `${turn++}-b`)];
    writeFileSync(from, text);
    const ran = spawnSync("python3", args(from, to), { input, encoding: "utf8" });
    assert.equal(ran.status, 0, ran.stderr);
    return readFileSync(to, "utf8");
  };
  const webhook = (text) => run((a, b) => ["-I", "-", a, b], python("./oracle-webhook.sh", "STAGE"), text);
  const mobile = (text) => run((a, b) => ["-", a, here("../deploy/caddy/mobile-backend.Caddyfile"), b], python("./vps-mobile-backend-caddy.sh", "PY"), text);
  const speed = (text) => run((a, b) => ["-I", here("./caddy-speed.py"), a, b], "", text);
  try {
    const old = "vvvion.space {\n\t@closed path /api/webhooks/* /api/cron/*\n\trespond @closed 404\n\treverse_proxy 127.0.0.1:18080\n}\n";
    const block = webhook(old).match(/\t# BEGIN VVVION CRYPTOPAY\n[\s\S]*?# END VVVION CRYPTOPAY\n/)[0];
    assert.match(block, /handle \/api\/webhooks\/cryptopay\/\* \{/);
    let text = webhook(old);
    for (const step of [mobile, speed, webhook, mobile, speed]) {
      text = step(text);
      assert.equal(text.split(block).length, 2);
      assert.ok(text.includes("respond @closed 404"));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
