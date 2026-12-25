import { deflate, inflate } from "./bytes.ts";

export type Picture = { bytes: Uint8Array; ext: "png" | "jpeg"; width: number; height: number };
/** Pixels a small server can unpack without trouble. */
const MAX_PIXELS = 12_000_000;

/** PNG and JPEG are what Word, PowerPoint and PDF all accept. */
export function readPicture(bytes: Uint8Array): Picture | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 32 && view.getUint32(0) === 0x89504e47) {
    const width = view.getUint32(16), height = view.getUint32(20);
    return width && height && width * height <= MAX_PIXELS && bytes[28] === 0 ? { bytes, ext: "png", width, height } : null;
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) { at += 1; continue; }
    const kind = bytes[at + 1]!;
    if (kind === 0xff || kind === 1 || (kind >= 0xd0 && kind <= 0xd8)) { at += kind === 0xff ? 1 : 2; continue; }
    if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4 && kind !== 0xc8 && kind !== 0xcc) {
      const height = view.getUint16(at + 5), width = view.getUint16(at + 7);
      return width && height ? { bytes, ext: "jpeg", width, height } : null;
    }
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

export type PdfPicture = { dict: string; data: Uint8Array; mask?: { dict: string; data: Uint8Array } };

export function pdfPicture(picture: Picture): PdfPicture {
  const { bytes, width, height } = picture;
  const size = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height}`;
  if (picture.ext === "jpeg") {
    let parts = 3;
    for (let at = 2; at + 9 < bytes.length;) {
      const kind = bytes[at + 1]!;
      if (bytes[at] === 0xff && kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) { parts = bytes[at + 9]!; break; }
      at += bytes[at] === 0xff && kind !== 0xff && !(kind >= 0xd0 && kind <= 0xd8) ? 2 + (bytes[at + 2]! << 8 | bytes[at + 3]!) : kind >= 0xd0 && kind <= 0xd8 ? 2 : 1;
    }
    return { dict: `${size} /ColorSpace /${parts === 1 ? "DeviceGray" : parts === 4 ? "DeviceCMYK /Decode [1 0 1 0 1 0 1 0]" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode`, data: bytes };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const depth = bytes[24]!, color = bytes[25]!;
  const data: Uint8Array[] = [];
  let palette: Uint8Array | null = null;
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at), name = String.fromCharCode(...bytes.subarray(at + 4, at + 8)), body = bytes.subarray(at + 8, at + 8 + length);
    if (name === "IDAT") data.push(body);
    else if (name === "PLTE") palette = body;
    else if (name === "IEND") break;
    at += 12 + length;
  }
  const packed = new Uint8Array(Buffer.concat(data));
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color] ?? 0;
  if (!channels) throw new Error("PNG");
  if (color === 0 || color === 2 || color === 3) {
    const space = color === 2 ? "/DeviceRGB" : color === 0 ? "/DeviceGray" : `[/Indexed /DeviceRGB ${(palette?.length ?? 3) / 3 - 1} <${Buffer.from(palette ?? new Uint8Array(3)).toString("hex")}>]`;
    return { dict: `${size} /ColorSpace ${space} /BitsPerComponent ${depth} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ${channels} /BitsPerComponent ${depth} /Columns ${width} >>`, data: packed };
  }
  // Transparency goes into a mask of its own.
  const wide = depth === 16 ? 2 : 1, unit = channels * wide, row = width * unit;
  const raw = inflate.zlib(packed, (row + 1) * height + 1024);
  const solid = channels - 1, pixels = new Uint8Array(width * height * solid), alpha = new Uint8Array(width * height);
  let previous = new Uint8Array(row);
  for (let y = 0; y < height; y += 1) {
    const start = y * (row + 1), filter = raw[start], line = raw.subarray(start + 1, start + 1 + row);
    for (let x = 0; x < row; x += 1) {
      const a = x >= unit ? line[x - unit]! : 0, b = previous[x]!, c = x >= unit ? previous[x - unit]! : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[x] = line[x]! + add;
    }
    for (let x = 0; x < width; x += 1) {
      for (let n = 0; n < solid; n += 1) pixels[(y * width + x) * solid + n] = line[x * unit + n * wide]!;
      alpha[y * width + x] = line[x * unit + solid * wide]!;
    }
    previous = line;
  }
  const clear = alpha.some((value) => value !== 255);
  return {
    dict: `${size} /ColorSpace /${solid === 1 ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /FlateDecode`, data: deflate(pixels),
    ...(clear ? { mask: { dict: `${size} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, data: deflate(alpha) } } : {}),
  };
}

/** The largest size inside a box without cropping. */
export function fit(picture: Picture, width: number, height: number): { w: number; h: number } {
  const scale = Math.min(width / picture.width, height / picture.height);
  return { w: picture.width * scale, h: picture.height * scale };
}
