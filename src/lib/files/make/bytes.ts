import { deflateSync, inflateSync } from "node:zlib";

export const inflate = {
  base64: (value: string) => new Uint8Array(Buffer.from(value, "base64")),
  zlib: (data: Uint8Array, max: number) => new Uint8Array(inflateSync(data, { maxOutputLength: max })),
};
export const deflate = (data: Uint8Array) => new Uint8Array(deflateSync(data, { level: 6 }));
export const xml = (text: string) =>
  // eslint-disable-next-line no-control-regex -- XML 1.0 has no way to write these.
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
