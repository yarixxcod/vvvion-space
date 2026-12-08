// Run after NITRO_PRESET=node-server VITE_AUTH_ENABLED=true npm run build:web. Uses an isolated DB.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const data = await mkdtemp(join(tmpdir(), "agent-prompt-browser-"));
const port = Number(process.env.ADMIN_SMOKE_PORT || "8844");
const base = `http://127.0.0.1:${port}`;
const email = "admin@example.invalid";
const secret = "local-admin-browser-fixture-not-for-production";
const token = randomUUID();
const cookieName = "__Host-grok-auth.session_token";
const user = "browser-admin-user";
let browser;
let server;
try {
  const pg = new PGlite(data);
  try {
    await pg.exec(
      "create table _migrations(name text primary key, applied_at timestamptz not null default now())",
    );
    for (const name of (await readdir("migrations"))
      .filter((path) => path.endsWith(".sql"))
      .sort()) {
      await pg.transaction(async (tx) => {
        await tx.exec(await readFile(join("migrations", name), "utf8"));
        await tx.query("insert into _migrations(name) values ($1)", [name]);
      });
    }
    await pg.query(
      `insert into "user" (id,name,email,"emailVerified") values ($1,'Alice',$2,true),('browser-circle-bob','Bob','bob@example.invalid',true)`,
      [user, email],
    );
    await pg.query(
      `insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ('local-test-session',$1,$2,now()+interval '1 hour',now())`,
      [user, token],
    );
    await pg.query(
      "insert into user_interests (user_id,topics,tone,skipped) values ($1,'','clear',true)",
      [user],
    );
    await pg.query("insert into members (user_id,role) values ($1,'admin')", [user]);
  } finally {
    await pg.close();
  }

  // No production environment, credentials or third-party connections in this fixture.
  const guard = join(data, "loopback-only.cjs");
  await writeFile(
    guard,
    `
    const net = require("node:net");
    const connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (...args) {
      const opt = Array.isArray(args[0]) ? args[0][0] : args[0];
      const host = typeof opt === "object" && opt ? opt.host :
        typeof opt === "number" && typeof args[1] === "string" ? args[1] : undefined;
      if (host && !["localhost", "127.0.0.1", "::1"].includes(host)) {
        throw new Error("Outbound networking is disabled in the admin test.");
      }
      return connect.apply(this, args);
    };
  `,
  );
  server = spawn(process.execPath, ["--require", guard, ".output/server/index.mjs"], {
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: "",
      PGLITE_DATA_DIR: data,
      PORT: String(port),
      HOST: "127.0.0.1",
      NITRO_PORT: String(port),
      NITRO_HOST: "127.0.0.1",
      BETTER_AUTH_URL: base,
      BETTER_AUTH_SECRET: secret,
      VITE_AUTH_ENABLED: "true",
      NODE_ENV: "production",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 30; i++) {
    if (
      await fetch(base).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i === 29) throw new Error("Local Nitro app unavailable");
    await delay(500);
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "ru-RU",
  });
  const page = await context.newPage();
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  );
  // Sign only the random session seeded above with the disposable server's test
  // key. This tests member authorization and never exercises sign-up or CAPTCHA.
  const signed = await serializeSignedCookie(cookieName, token, secret);
  await page.context().addCookies([
    {
      name: cookieName,
      value: signed.split(";")[0].slice(cookieName.length + 1),
      domain: "127.0.0.1",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const auth = await page.request.get(base + "/api/auth/get-session");
  assert.equal(
    (await auth.json())?.user?.id,
    user,
    "local fixture authenticates as the seeded admin",
  );
  page.setDefaultTimeout(20_000);
  const url = `${base}/?place=admin&adminTab=prompt&lang=ru`;
  const activeLabel = "Инженерный шаблон";
  const saveLabel = "Сохранить и применить";
  const heading = page.getByRole("heading", { name: "Системный промпт", exact: true });
  await page.goto(url);
  await heading.waitFor();
  const editor = page.getByRole("textbox", { name: activeLabel, exact: true });
  const save = page.getByRole("button", { name: saveLabel, exact: true });
  const original = await editor.inputValue();
  assert.match(original, /инструмент/iu, "opens the shipped engineering prompt");
  assert.equal(await save.isDisabled(), true);
  const dimensions = await editor.boundingBox();
  assert.ok(
    dimensions &&
      dimensions.x >= 0 &&
      dimensions.x + dimensions.width <= 390 &&
      dimensions.height >= 200,
    "editor fits a narrow phone",
  );

  const staleTab = await context.newPage();
  staleTab.setDefaultTimeout(20_000);
  await staleTab.goto(url);
  const staleEditor = staleTab.getByRole("textbox", { name: activeLabel, exact: true });
  await staleEditor.waitFor();
  const active = original + "\n\nПроверка сохранённой версии.";
  await editor.fill(active);
  await save.click();
  await page.getByText("Своя версия активна", { exact: true }).waitFor();
  assert.equal(await editor.inputValue(), active);
  await staleEditor.fill("Другая версия");
  await staleTab.getByRole("button", { name: saveLabel, exact: true }).click();
  await staleTab.getByRole("alert").getByText("Не удалось сохранить.", { exact: false }).waitFor();
  assert.equal(await staleEditor.inputValue(), "Другая версия", "failed saves retain the draft");
  await staleTab.close();

  await page.reload();
  await editor.waitFor();
  assert.equal(await editor.inputValue(), active, "changed prompt is still active after reload");
  await page.getByRole("button", { name: "Восстановить стандартный", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Восстановить стандартный промпт?" });
  await confirm.getByRole("button", { name: "Подтвердить", exact: true }).click();
  await page.getByText("Стандартная версия активна", { exact: true }).waitFor();
  assert.equal(await editor.inputValue(), original);
  if (process.env.ADMIN_SMOKE_SCREENSHOT)
    await page.screenshot({ path: process.env.ADMIN_SMOKE_SCREENSHOT });
  console.log(
    "Prompt admin smoke: original template, mobile width, save, stale edit, reload and reset",
  );
} finally {
  await browser?.close();
  if (server?.pid) {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
  }
  await rm(data, { recursive: true, force: true });
}
