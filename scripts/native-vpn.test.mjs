import assert from "node:assert/strict";
import test from "node:test";
import { nativeVpnImporter, nativeVpnSubscriptionUrl } from "../src/lib/native/vpn.ts";

const origin = { location: { origin: "https://vvvion.space" } };
const url = nativeVpnSubscriptionUrl("a".repeat(32));

test("only an available VPN bridge on an allowed site can import the subscription", async () => {
  let sent;
  const VvvionApp = {
    vpnAvailable: () => true,
    vpnImport: async (value) => {
      sent = value;
      return { id: 1, state: "IDLE", accepted: true };
    },
  };
  assert.equal(nativeVpnImporter(origin), undefined);
  assert.equal(nativeVpnImporter({ ...origin, VvvionApp: { ...VvvionApp, vpnAvailable: () => false } }), undefined);
  assert.equal(nativeVpnImporter({ location: { origin: "https://preview.test" }, VvvionApp }), undefined);
  const importer = nativeVpnImporter({ ...origin, VvvionApp });
  assert.equal(await importer("https://vvvion.space.example/api/vpn/" + "a".repeat(32)), false);
  assert.equal(await importer(url + "?extra=1"), false);
  assert.equal(sent, undefined);
  assert.equal(await importer(url), true);
  assert.equal(sent, url);
});

test("desktop import requires the method and returns the native acknowledgement", async () => {
  assert.equal(nativeVpnImporter({ ...origin, VvvionDesktop: { isDesktop: true } }), undefined);
  const VvvionDesktop = {
    isDesktop: true,
    importVpn: async (value, name) => {
      assert.equal(value, url);
      assert.equal(name, "VVVion Connect");
      return false;
    },
  };
  const importer = nativeVpnImporter({ ...origin, VvvionDesktop });
  assert.equal(await importer(url), false);
});
