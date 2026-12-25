import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function bridge(desktop, { hidden = false, focus = true } = {}) {
  const exports = {};
  const js = ts.transpileModule(readFileSync("src/lib/app-bridge.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const shell = { VvvionDesktop: desktop };
  new Function("require", "exports", "window", "document", "navigator", js)(() => ({}), exports, shell, { hidden, hasFocus: () => focus }, { userAgent: "Mozilla/5.0" });
  return exports;
}
function program(features) {
  const calls = [];
  const note = (name) => (...args) => { calls.push([name, ...args]); return Promise.resolve(true); };
  return { calls, isDesktop: true, platform: "windows", version: "0.5.0", has: (name) => features.includes(name), notify: note("notify"), badge: note("badge"), checkUpdates: note("checkUpdates") };
}

test("the Windows program is away without the focus, a browser tab only when hidden", () => {
  assert.equal(bridge(program([]), { focus: false }).pageAway(), true);
  assert.equal(bridge(program([]), { focus: true }).pageAway(), false);
  assert.equal(bridge(undefined, { focus: false }).pageAway(), false);
  assert.equal(bridge(undefined, { hidden: true }).pageAway(), true);
});

test("notifications carry the address, the counter goes to the taskbar", () => {
  const shell = program(["notify", "badge", "checkUpdates"]), app = bridge(shell);
  assert.equal(app.appNotify({ id: "ai:1", channel: "ai", title: "Ответ готов", url: "/?chat=abc" }), true);
  assert.equal(shell.calls[0][1].url, "/?chat=abc");
  app.appNotify({ id: "ai:2", channel: "ai", title: "x", url: "https://evil.example/" });
  assert.equal("url" in shell.calls[1][1], false);
  app.appBadge(3.7);
  app.appBadge(-1);
  assert.deepEqual(shell.calls.slice(2), [["badge", 3], ["badge", 0]]);
  assert.equal(app.appCheckUpdates(), true);
});

test("an older program without the new features is left alone", () => {
  const shell = program(["notify"]), app = bridge(shell);
  app.appBadge(5);
  assert.equal(app.appCheckUpdates(), false);
  assert.deepEqual(shell.calls, []);
});
