import assert from "node:assert/strict";
import { test } from "node:test";
import { looksSecret, readAddress } from "./address.ts";
import { parseJettons, parsePrices, parseTonNfts, units } from "./parse.ts";

test("addresses are told apart and typos are caught", () => {
  assert.deepEqual(readAddress(" 0xD8dA6BF26964aF9D7eEd9e03E53415D37aA96045 "), { chain: "eth", address: "0xd8da6bf26964af9d7eed9e03e53415d37aa96045" });
  assert.equal(readAddress("EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs")?.chain, "ton");
  assert.equal(readAddress("EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDt"), null, "one wrong letter");
  assert.equal(readAddress("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4")?.chain, "btc");
  assert.equal(readAddress("BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4")?.address, "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4");
  assert.equal(readAddress("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5"), null);
  assert.equal(readAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")?.chain, "btc");
  assert.equal(readAddress("hello"), null);
});

test("a seed phrase or a key is recognised before it is sent anywhere", () => {
  assert.equal(looksSecret("abandon ability able about above absent absorb abstract absurd abuse access accident"), true);
  assert.equal(looksSecret("a".repeat(64)), true);
  assert.equal(looksSecret("0xd8da6bf26964af9d7eed9e03e53415d37aa96045"), false);
});

test("only known tokens and clean NFTs are shown", () => {
  assert.equal(units("1500000000", 9), 1.5);
  assert.equal(units("5", 9), 0.000000005);
  assert.equal(units("x", 9), 0);
  const coins = parseJettons({ balances: [
    { balance: "2500000", price: { prices: { USD: 1 } }, jetton: { symbol: "USD₮", name: "Tether USD", decimals: 6, verification: "whitelist", image: "https://a/b.png" } },
    { balance: "999", jetton: { symbol: "FREE", decimals: 0, verification: "none" } },
  ] });
  assert.deepEqual(coins, [{ symbol: "USD₮", name: "Tether USD", amount: 2.5, usd: 2.5, image: "https://a/b.png" }]);
  const id = `0:${"a".repeat(64)}`;
  const nfts = parseTonNfts({ nft_items: [
    { address: id, metadata: { name: "Cup #7" }, collection: { name: "Cups" }, previews: [{ resolution: "100x100", url: "https://a/1" }, { resolution: "500x500", url: "https://a/5" }], trust: "whitelist" },
    { address: id, trust: "none", metadata: { name: "Voucher on best-ton.xyz" } },
    { address: id, trust: "blacklist", metadata: { name: "claim prize" } },
  ] });
  assert.deepEqual(nfts, [{ id, name: "Cup #7", collection: "Cups", image: "https://a/5", url: `https://tonviewer.com/${id}` }]);
  assert.deepEqual(parsePrices({ bitcoin: { usd: 100, rub: 8000, usd_24h_change: -1.5 }, tether: {} }), { BTC: { usd: 100, rub: 8000, change: -1.5 } });
  assert.deepEqual(parseJettons(null), []);
});
