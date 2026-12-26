import assert from "node:assert/strict";
import test from "node:test";
import { megaDocumentPolicy } from "../social/mega-document-policy.ts";
import { isLive, STATIONS, stationCover, stationOf } from "./stations.ts";

test("every stream is https, goes straight to the station and is allowed by the policy of the page", () => {
  const media = /media-src ([^;]+)/.exec(megaDocumentPolicy([]))?.[1]?.split(" ") ?? [];
  const allowed = (host: string) => media.some((item) => item === `https://${host}` || (item.startsWith("https://*.") && host.endsWith(item.slice("https://*".length))));
  assert.equal(new Set(STATIONS.map((station) => station.id)).size, STATIONS.length);
  for (const station of STATIONS) {
    assert.ok(station.streams.length && station.about.ru && station.about.en && station.about.kk);
    for (const stream of station.streams) {
      const url = new URL(stream);
      assert.equal(url.protocol, "https:");
      assert.ok(allowed(url.hostname), url.hostname);
    }
    assert.equal(stationOf(station.streams[0]!)?.id, station.id);
    assert.match(stationCover(station), /^data:image\/svg\+xml,%3Csvg/);
  }
  assert.equal(isLive("/api/podcast/1"), false);
  assert.equal(allowed("evil.example"), false);
});
