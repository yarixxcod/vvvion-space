export const CHAINS = ["ton", "eth", "btc"] as const;
export type Chain = (typeof CHAINS)[number];
export const WALLET_MAX = 5;

/** CRC16-XMODEM, the check inside a TON address. */
function crc16(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
function tonOk(text: string): boolean {
  if (!/^[EUk0][Qf][A-Za-z0-9_\-+/]{46}$/.test(text)) return false;
  const bytes = Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
  // Test network addresses carry the 0x80 bit and hold no real coins.
  return bytes.length === 36 && (bytes[0]! & 0x80) === 0 && crc16(bytes.subarray(0, 34)) === (bytes[34]! << 8 | bytes[35]!);
}

const B32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
/** BIP-173 / BIP-350 checksum of a bc1 address. */
function bech32Ok(text: string): boolean {
  const low = text.toLowerCase();
  if (low !== text && text.toUpperCase() !== text) return false;
  if (!/^bc1[a-z0-9]{11,87}$/.test(low)) return false;
  const data = [...low.slice(3)].map((char) => B32.indexOf(char));
  if (data.includes(-1)) return false;
  let chk = 1;
  for (const value of [3, 3, 0, 2, 3, ...data]) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((gen, i) => { if ((top >> i) & 1) chk ^= gen; });
  }
  return chk === (data[0] === 0 ? 1 : 0x2bc830a3);
}

/** Tells the network by the look of a public address. Null: not an address. */
export function readAddress(input: string): { chain: Chain; address: string } | null {
  const text = input.trim().replace(/^(ton:\/\/transfer\/|ton:|ethereum:|bitcoin:)/i, "").replace(/\?.*$/, "");
  if (/^0x[0-9a-f]{40}$/i.test(text)) return { chain: "eth", address: text.toLowerCase() };
  if (tonOk(text)) return { chain: "ton", address: text.replace(/\+/g, "-").replace(/\//g, "_") };
  if (bech32Ok(text)) return { chain: "btc", address: text.toLowerCase() };
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(text)) return { chain: "btc", address: text };
  return null;
}

/** A seed phrase or a private key pasted by mistake: must never leave the page. */
export function looksSecret(input: string): boolean {
  const text = input.trim();
  const words = text.split(/\s+/);
  return (words.length >= 11 && words.every((word) => /^[a-z]{3,8}$/i.test(word))) || /^(0x)?[0-9a-f]{64}$/i.test(text) || /^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(text);
}

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-5)}`;
export const explorerUrl = (chain: Chain, address: string) =>
  chain === "ton" ? `https://tonviewer.com/${address}` : chain === "eth" ? `https://etherscan.io/address/${address}` : `https://mempool.space/address/${address}`;
