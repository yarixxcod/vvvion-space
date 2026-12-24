import assert from "node:assert/strict";
import test from "node:test";
import { megaDocumentPolicy } from "./mega-document-policy.ts";

test("extend the document CSP only for named TLS node origins", () => {
  const policy = megaDocumentPolicy([
    { domain: "disk.vvvion.space", port: 8742 },
    { domain: "disk.example.com", port: 12345 },
    { domain: "a.invalid;script-src *", port: 8742 },
    { domain: "forbidden.example.com", port: 8443 },
  ]);
  assert.match(policy, /connect-src 'self' https:\/\/speed\.cloudflare\.com https:\/\/cdn\.jsdelivr\.net\/npm\/uisfx@[\d.]+\/sounds\/ https:\/\/disk\.example\.com:12345 https:\/\/disk\.vvvion\.space:8742;/);
  assert.match(policy, /media-src [^;]+https:\/\/disk\.vvvion\.space:8742;/);
  assert.match(policy, /script-src 'self' 'unsafe-inline';/);
  assert.doesNotMatch(policy, /script-src \*|forbidden\.example\.com/);
});
