// Smoke the signed-in games entry on disposable PGlite; never connects to production.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";
import { chromium } from "playwright";
import { gardenMatches, GARDEN_WIDTH } from "../src/lib/games/arcade.ts";

const data = await mkdtemp(join(tmpdir(), "arcade-browser-"));
const port = Number(process.env.ARCADE_SMOKE_PORT || "8843");
const base = `http://127.0.0.1:${port}`;
const secret = "isolated-arcade-browser-test-not-a-production-secret";
const cookieName = "__Host-grok-auth.session_token";
const token = randomUUID();
const answers = [
  "Mercury",
  "The Moon",
  "Distance",
  "Jupiter",
  "Milky Way",
  "Nitrogen",
  "Yuri Gagarin",
  "A star",
];

let server;
try {
  const pg = new PGlite(data);
  try {
    await pg.exec(
      "create table _migrations(name text primary key, applied_at timestamptz not null default now())",
    );
    for (const name of (await readdir("migrations"))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await pg.transaction(async (tx) => {
        await tx.exec(await readFile(join("migrations", name), "utf8"));
        await tx.query("insert into _migrations(name) values ($1)", [name]);
      });
    }
    await pg.exec(`insert into "user" (id,name,email,"emailVerified") values ('arcade-test','Arcade Fixture','arcade@example.invalid',true);
      insert into user_interests (user_id,topics,tone,skipped) values ('arcade-test','','clear',true)`);
    await pg.query(
      `insert into "session" (id,"userId",token,"expiresAt","updatedAt")
      values ('arcade-fixture-session','arcade-test',$1,now()+interval '1 hour',now())`,
      [token],
    );
  } finally {
    await pg.close();
  }
  // The server can warm its catalog during boot. Mock every non-fixture fetch
  // and do not inherit any credentials, even on contributors' workstations.
  const presto = join(data, "fixture-network.mjs");
  await writeFile(
    presto,
    `
    const next = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.origin !== ${JSON.stringify(base)}) {
        return Response.json({ fixture: "external request disabled" }, { status: 503 });
      }
      return next(input, init);
    };
  `,
  );
  server = spawn(process.execPath, ["--import", presto, ".output/server/index.mjs"], {
    env: {
      PATH: process.env.PATH,
      HOME: data,
      NODE_ENV: "production",
      DATABASE_URL: "",
      PGLITE_DATA_DIR: data,
      HOST: "127.0.0.1",
      PORT: String(port),
      NITRO_PORT: String(port),
      NITRO_HOST: "127.0.0.1",
      BETTER_AUTH_URL: base,
      BETTER_AUTH_SECRET: secret,
      VITE_AUTH_ENABLED: "true",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 40; i++) {
    if (
      await fetch(base).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i === 39) throw new Error("Arcade fixture did not start");
    await delay(500);
  }
  for (const width of [390, 1280]) {
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        ...(process.env.CHROMIUM_SINGLE_PROCESS === "1"
          ? ["--no-zygote", "--single-process", "--disable-gpu"]
          : []),
      ],
    });
    try {
      const page = await browser.newPage({
        viewport: { width, height: 840 },
        isMobile: width < 500,
        hasTouch: width < 500,
        serviceWorkers: "block",
      });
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
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
      );
      const serverActions = [];
      page.on("request", (req) => {
        if (req.method() === "POST" && /\/_serverFn\//.test(new URL(req.url()).pathname))
          serverActions.push(req.url());
      });
      await page.goto(base + "/?place=play&lang=en");
      const catalog = page.locator("[data-games-catalog]");
      await page.getByRole("tab", { name: /^Games/ }).click();
      await catalog.waitFor({ timeout: 12000 });
      const open = (name) => catalog.getByRole("button", { name: new RegExp(name, "i") }).click();
      const back = () => page.getByRole("button", { name: "Back to games", exact: true }).click();
      const baseline = serverActions.length;
      let progress = await catalog.locator("[data-arcade-progress]").innerText();
      await open("Space Quiz");
      const quiz = page.locator('[data-game-board="trivia"]');
      for (const [i, answer] of answers.entries()) {
        await quiz.getByRole("button", { name: answer, exact: true }).click();
        await quiz.getByText("Correct!", { exact: true }).waitFor();
        await quiz
          .getByRole("button", { name: i < 7 ? "Next" : "See result", exact: true })
          .click();
      }
      await quiz.getByText("8 / 8").waitFor();
      await back();
      const newProgress = await catalog.locator("[data-arcade-progress]").innerText();
      assert.notEqual(newProgress, progress);
      progress = newProgress;

      await open("Star Garden");
      const grid = page.locator('[data-game-board="garden"]');
      const pieces = grid.locator("[data-garden-piece]");
      const board = await pieces.evaluateAll((nodes) =>
        nodes.map((node) => Number(node.dataset.gardenPiece)),
      );
      let found = false;
      for (const i of board.keys()) {
        for (const j of [i % GARDEN_WIDTH < GARDEN_WIDTH - 1 ? i + 1 : -1, i + GARDEN_WIDTH]) {
          if (j < 0 || j >= board.length) continue;
          const next = [...board];
          [next[i], next[j]] = [next[j], next[i]];
          if (gardenMatches(next).size === 0) continue;
          await pieces.nth(i).click();
          await pieces.nth(j).click();
          await page.getByText("Moves left: 11", { exact: false }).waitFor();
          found = true;
          break;
        }
        if (found) break;
      }
      assert.equal(found, true, "new board always has a legal match");
      await back();
      await open("Orbital Blocks");
      await page.getByRole("button", { name: "Start", exact: true }).click();
      const boardTarget = page.getByLabel("Orbital Blocks board");
      await boardTarget.press("ArrowLeft");
      await page.getByRole("button", { name: "Drop", exact: true }).click();
      await page.getByRole("button", { name: "Pause", exact: true }).click();
      await page.getByRole("button", { name: "Resume", exact: true }).waitFor();
      await back();
      await open("Fifteen Puzzle");
      await page.getByRole("button", { name: "Shuffle and play", exact: true }).click();
      await page.getByText("Moves: 0").waitFor();
      const field = page.locator('[aria-label="15 Puzzle"][tabindex="0"]');
      for (const dir of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
        await field.press(dir);
        if (await page.getByText("Moves: 1", { exact: true }).isVisible()) break;
      }
      await page.getByText("Moves: 1", { exact: true }).waitFor();
      await back();
      assert.equal(await catalog.locator("[data-arcade-progress]").innerText(), progress);
      assert.ok(
        serverActions.length <= baseline,
        "practice rounds do not call wallet or payout server actions",
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        true,
      );
    } finally {
      await browser.close();
    }
  }
  console.log(
    "Arcade browser: signed-in catalog and four new games, touch-size and desktop viewports, quiz XP, no payouts.",
  );
} finally {
  if (server && server.exitCode === null) {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
  }
  await rm(data, { recursive: true, force: true });
}
