import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeChatFrame } from "./chat-stream.ts";

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}`;

test("the app hears that an answer was cut and which files came", () => {
  assert.deepEqual(decodeChatFrame(frame("meta", { truncated: true }), true), { event: "meta", data: { truncated: true } });
  assert.equal(decodeChatFrame(frame("meta", { truncated: true })), undefined);
  assert.deepEqual(decodeChatFrame(frame("file", { file: { id: "a", name: "Отчёт.pdf", mime: "application/pdf", size: 12.7, url: "/api/disk/abcdefgh" } }), true),
    { event: "file", data: { id: "a", name: "Отчёт.pdf", mime: "application/pdf", size: 12, url: "/api/disk/abcdefgh" } });
  assert.equal(decodeChatFrame(frame("file", { file: { id: "a", name: "x", url: "https://evil.example/x" } }), true), undefined);
});
