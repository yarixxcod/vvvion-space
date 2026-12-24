import { encode } from "uqr";

/** Round modules and soft corner marks. The quiet zone and the dark-on-white contrast stay, so cameras read it at once. */
export function qrArt(text: string): string {
  const { data, size } = encode(text, { ecc: "M", border: 0 });
  const quiet = 3;
  const full = size + quiet * 2;
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  let path = "";
  data.forEach((row, y) => {
    for (let x = 0; x < size; x += 1) {
      if (!row[x] || finder(x, y)) continue;
      let end = x;
      while (end + 1 < size && row[end + 1] && !finder(end + 1, y)) end += 1;
      // Neighbours in a row flow into one capsule.
      const width = end - x;
      path += `M${x + quiet + 0.5} ${y + quiet + 0.04}h${width}a.46 .46 0 0 1 0 .92h${-width}a.46 .46 0 0 1 0 -.92z`;
      x = end;
    }
  });
  const eye = (x: number, y: number) =>
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.9" fill="none" stroke="#141417"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="1" fill="#534477"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}"><rect width="${full}" height="${full}" fill="#fff"/><path d="${path}" fill="#141417"/>${eye(quiet, quiet)}${eye(quiet + size - 7, quiet)}${eye(quiet, quiet + size - 7)}</svg>`;
}
