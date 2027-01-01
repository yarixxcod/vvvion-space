// Every sheet is global: two sheets that style one bare class fight on every page that has loaded both.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const files = readdirSync("src", { recursive: true }).map(String).filter((name) => name.endsWith(".css"));
const clean = (name) => readFileSync(`src/${name}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

test("no two sheets call different animations by one name", () => {
  const owners = new Map();
  for (const file of files) for (const [, name] of clean(file).matchAll(/@keyframes\s+([\w-]+)/g)) owners.set(name, new Set([...(owners.get(name) ?? []), file]));
  assert.deepEqual([...owners].filter(([, list]) => list.size > 1).map(([name, list]) => `${name}: ${[...list].join(", ")}`), []);
});

test("the sign-in page shares no class with the rest of the site", () => {
  const classes = (file) => new Set([...clean(file).matchAll(/\.([a-z][\w-]*)(?=[^{}]*\{)/g)].map((match) => match[1]));
  const login = files.find((file) => file.endsWith("login-stage.css"));
  const own = [...classes(login)].filter((name) => name.startsWith("lgs-"));
  assert.ok(own.length > 3);
  for (const file of files) if (file !== login) assert.deepEqual(own.filter((name) => classes(file).has(name)), [], file);
});
