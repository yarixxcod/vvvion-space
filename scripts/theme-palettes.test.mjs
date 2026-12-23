import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PAPER_BG, PAPERS } from "../src/lib/ai/paper.ts";

const css = readFileSync("src/styles.css", "utf8");
const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const tokens = (text) => Object.fromEntries([...text.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})\b/g)].map((m) => [m[1], m[2]]));
const base = {
  dark: { ...tokens(/:root\{([^}]*)\}/.exec(css)[1]), warn: "#e9c46a" },
  light: { ...tokens(/html\.light\{([^}]*)\}/.exec(css)[1]), warn: "#7a5200" },
};

test("every theme recolours the interface, keeps text readable and matches the page background", () => {
  for (const { id } of PAPERS) for (const [index, mode] of ["dark", "light"].entries()) {
    const row = id === "plain" ? "" : css.match(new RegExp(`data-preview-mode="${mode}"\\]\\[data-paper="${id}"\\] \\{ (--bg:[^}]*)\\}`))?.[1];
    assert.notEqual(row, undefined, `${id} ${mode}`);
    const palette = { ...base[mode], ...tokens(row) };
    assert.equal(palette.bg, PAPER_BG[id][index], `${id} ${mode} background`);
    for (const text of ["fg", "muted", "faint", "accent", "danger", "ok", "warn"]) for (const surface of ["bg", "elev", "subtle"])
      assert.ok(contrast(palette[text], palette[surface]) >= 4.5, `${id} ${mode} ${text} on ${surface}`);
    assert.ok(contrast(palette.accent, palette["accent-fg"]) >= 4.5, `${id} ${mode} button label`);
    assert.ok(contrast(palette["line-strong"], palette.elev) >= 3, `${id} ${mode} control edge`);
  }
});
