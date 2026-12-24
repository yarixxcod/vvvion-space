/** A tiny GeoIP database for tests: one made-up address per country, in the same MMDB format as the real one. */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const COUNTRIES = ["RU", "KZ", "BY", "AM", "AZ", "KG", "TJ", "UZ", "MD", "TM", "DE", "US"];

/** @param {string} value */
const text = (value) => Buffer.concat([Buffer.from([0x40 | value.length]), Buffer.from(value)]);
/** @param {[string, Buffer][]} entries @returns {Buffer} */
const map = (entries) => Buffer.concat([Buffer.from([0xe0 | entries.length]), ...entries.flatMap(([key, value]) => [text(key), value])]);
/** @param {number} value */
const uint16 = (value) => Buffer.from([0xa2, value >> 8, value & 255]);
/** @param {number} value */
const uint32 = (value) => { const out = Buffer.alloc(5); out[0] = 0xc4; out.writeUInt32BE(value, 1); return out; };
/** @param {number} value */
const uint64 = (value) => { const out = Buffer.alloc(10); out[0] = 8; out[1] = 2; out.writeBigUInt64BE(BigInt(value), 2); return out; };

/** The test address of a country, or an address that the database does not know. @param {string} country */
export const testIp = (country) => `203.0.113.${COUNTRIES.indexOf(country) + 1 || 250}`;

export function testGeoDatabase() {
  /** @type {(null | number | { data: number })[][]} */
  const nodes = [[null, null]];
  const records = COUNTRIES.map((code) => map([["country", map([["iso_code", text(code)]])]]));
  const offsets = records.map((_, index) => records.slice(0, index).reduce((sum, item) => sum + item.length, 0));
  COUNTRIES.forEach((code, index) => {
    const bits = testIp(code).split(".").flatMap((part) => [...Number(part).toString(2).padStart(8, "0")].map(Number));
    let at = 0;
    bits.forEach((bit, depth) => {
      if (depth === 31) nodes[at][bit] = { data: offsets[index] };
      else {
        if (nodes[at][bit] === null) nodes[at][bit] = nodes.push([null, null]) - 1;
        at = Number(nodes[at][bit]);
      }
    });
  });
  const tree = Buffer.alloc(nodes.length * 6);
  nodes.flat().forEach((slot, index) => {
    tree.writeUIntBE(slot === null ? nodes.length : typeof slot === "number" ? slot : nodes.length + 16 + slot.data, index * 3, 3);
  });
  const meta = map([
    ["node_count", uint32(nodes.length)], ["record_size", uint16(24)], ["ip_version", uint16(4)],
    ["database_type", text("VVVion-Test")], ["languages", Buffer.from([0, 4])],
    ["binary_format_major_version", uint16(2)], ["binary_format_minor_version", uint16(0)],
    ["build_epoch", uint64(1_700_000_000)], ["description", map([])],
  ]);
  const path = join(mkdtempSync(join(tmpdir(), "vvvion-geo-")), "country.mmdb");
  writeFileSync(path, Buffer.concat([tree, Buffer.alloc(16), ...records, Buffer.from([0xab, 0xcd, 0xef]), Buffer.from("MaxMind.com"), meta]));
  return path;
}
