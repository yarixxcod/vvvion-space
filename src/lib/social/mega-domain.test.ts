import assert from "node:assert/strict";
import test from "node:test";
import { compareMegaDns, megaDnsAddresses, normalizeMegaDomain } from "./mega-domain.server.ts";

test("MEGA domains are canonical hostnames and honor label boundaries", () => {
  assert.equal(normalizeMegaDomain("Диск.VVVion.space.", "vvvion.space"), "xn--d1aig1a.vvvion.space");
  for (const value of ["127.0.0.1", "127.1", "*.a.com", "a.com:44", "a.com/path", "a.com%00", "a.local", "localhost", "a..com", "a.test", "metadata.google.com"]) {
    assert.throws(() => normalizeMegaDomain(value), /публичный/);
  }
  assert.throws(() => normalizeMegaDomain("notvvvion.space", "vvvion.space"), /зоне/);
});

test("both resolvers must agree on the public IPv4 and no alternate address", () => {
  const ip = "8.8.8.8";
  const domain = "disk.vvvion.space";
  assert.deepEqual(megaDnsAddresses({ Status: 3 }, 1), []);
  assert.deepEqual(megaDnsAddresses({ Status: 0, Answer: [{ type: 1, data: ip }] }, 1), [ip]);
  assert.throws(() => megaDnsAddresses({ Status: 0, Answer: [{ type: 1, data: "169.254.169.254" }] }, 1), /зарезервированный/);
  assert.equal(compareMegaDns(domain, ip, [[], []], []).status, "pending");
  assert.equal(compareMegaDns(domain, ip, [[ip], []], []).status, "mismatch");
  assert.equal(compareMegaDns(domain, ip, [[ip], [ip]], ["2606:4700::1111"]).status, "mismatch");
  assert.equal(compareMegaDns(domain, ip, [[ip], [ip]], []).status, "ok");
});
