import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { localWear, parseWttr } from "../src/lib/weather/parse.ts";

function load(stubs) {
  const built = ts.transpileModule(readFileSync("src/lib/mobile/sections.server.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  const require = id => {
    if (!(id in stubs)) throw new Error("Missing stub: " + id);
    return stubs[id];
  };
  new Function("require", "module", "exports", built)(require, mod, mod.exports);
  return mod.exports;
}

function fixtures() {
  const actors = [];
  const ledger = { balance: 42, invite: { code: "invite", earned: 1000 },
    history: [{ id: "move", direction: "in", amount: 10, createdAt: "2026-12-07T04:30:00Z", name: "Alex", note: "" }],
    card: { pan: "sensitive" } };
  const myFolder = "1234567890123456";
  const api = load({
    "@/lib/db": { getSql: async () => async (_parts, actor) => { actors.push(actor); return [{ city: "Алматы" }]; } },
    "@/lib/fx/service": { fetchFx: async () => ({ quotes: [{ code: "USD", perBase: 0.02 }] }) },
    "@/lib/fx/parse": { cleanFx: code => code === "RUB" ? code : null },
    "@/lib/weather/service": { fetchWttr: async city => ({ city, temp: 4, feels: 1, wind: 5, humidity: 80, code: 122, days: [{ date: "2026-12-08", min: 2, max: 6, code: 122 }] }) },
    "@/lib/weather/parse": { localWear },
    "@/lib/calendar/sql.server": { listOccurrences: async actor => { actors.push(actor); return { events: [{ id: "mine", title: "Agenda", startsAt: "2026-12-08T11:00:00Z", endsAt: "2026-12-08T11:20:00Z", notes: "private details" }] }; } },
    "@/lib/pay/shop.server": { shopCatalog: async () => ({ items: [{ sku: "example" }] }) },
    "@/lib/pay/topup.server": { readWalletBalance: async actor => { actors.push(actor); return 42; } },
    "@/lib/pay/vubli-float.server": { readVubliRate: async () => ({ perRubX1000: 10000, version: "f1-1" }) },
    "@/lib/pay/vubli-rate": { packagesBody: () => ({ baseVubPerRub: 10, tiers: [{ id: "m" }] }) },
    "@/lib/social/bank": { readMobileBankActivity: async actor => { actors.push(actor); return ledger; } },
    "@/lib/social/disk": { readDisk: async (actor, { folderId }) => { actors.push(actor); assert.ok(folderId !== undefined); return {
      folders: [{ id: myFolder, name: "My folder" }],
      files: [{ id: "test", name: "photo.webp", bytes: 42, mime: "image/webp", kind: "image", url: "/api/disk/test", createdAt: "2026-12-07T01:00:00Z" }],
      used: 42, quota: 100,
    }; } },
    "@/lib/social/disk-path": { DISK_ID: /^[A-Za-z0-9_-]{16,64}$/ },
    "@/lib/mobile/http.server": { mobileError: (status, message) => { throw Object.assign(new Error(message), { status }); } },
  });
  return { api, actors, myFolder };
}

test("services/shop anonymous projections contain no personalized data", async () => {
  const { api, actors } = fixtures();
  assert.deepEqual(await api.loadMobileShop(null), { items: [{ sku: "example" }], wallet: { balance: null } });
  assert.deepEqual(await api.loadMobileServices(null),
    { weather: null, rates: [{ code: "USD", value: 0.02, delta: null }], calendar: [], ratesBase: "RUB", cities: [] });
  assert.deepEqual(actors, []);
  const data = await api.loadMobileServices("owner");
  assert.deepEqual(actors, ["owner", "owner", "owner"]);
  assert.equal(data.weather.city, "Алматы");
  assert.equal(data.weather.humidity, 80);
  assert.deepEqual(data.calendar, [{ id: "mine", title: "Agenda", at: "2026-12-08T11:00:00Z", durationMin: 20 }]);
  await assert.rejects(api.loadMobileServices(null, new Request("https://vvvion.space/api/mobile/v1/services?city=a%2Fb")), { status: 400 });
});

test("bank/disk projections omit sensitive fields, validate owner-scoped folder", async () => {
  const { api, actors, myFolder } = fixtures();
  const bank = await api.loadMobileBank("owner");
  assert.deepEqual(bank, { balance: 42, rate: { baseVubPerRub: 10, tiers: [{ id: "m" }] },
    history: [{ id: "move", kind: "in", amount: 10, at: "2026-12-07T04:30:00.000Z", title: "Alex" }],
    invite: { code: "invite", earned: 1000 } });
  const result = await api.loadMobileDisk("owner");
  assert.equal(result.entries[0].path, "/" + myFolder);
  assert.equal(result.entries[1].url, "/api/disk/test");
  assert.deepEqual(result.usage, { usedBytes: 42, limitBytes: 100 });
  assert.equal((await api.loadMobileDisk("owner", "/" + myFolder)).entries.length, 1);
  await assert.rejects(api.loadMobileDisk("owner", "/../../foreign"), { status: 400 });
  await assert.rejects(api.loadMobileDisk("owner", "/another-folder-id"), { status: 404 });
  assert.ok(actors.every(actor => actor === "owner"));
});

test("strict mobile weather never returns missing measurements as zeroes; web shape is unchanged", () => {
  const now = { temp_C: "3", FeelsLikeC: "0", weatherCode: "122", windspeedKmph: "71", humidity: "88" };
  const sample = { current_condition: [now], weather: [{ date: "2026-12-08", maxtempC: "6", mintempC: "2" }] };
  const mobile = parseWttr(sample, "Алматы", true);
  assert.equal(mobile.humidity, 88);
  assert.equal(mobile.wind, 71);
  assert.equal(mobile.days[0].date, "2026-12-08");
  assert.equal(parseWttr(sample, "Алматы").days[0].date, undefined);
  assert.throws(() => parseWttr({ current_condition: [{ ...now, temp_C: undefined }] }, "Алматы", true));
});
