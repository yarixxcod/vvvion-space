/** The outline of a city as three SVG paths on one sheet. Pure: from the answer of OpenStreetMap to the paths. */
export type CityMap = { roads: string; streets: string; water: string };
export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 620;

export type MapFrame = { south: number; west: number; north: number; east: number };
/** The bigger the city, the more of it fits. */
export function frameOf(lat: number, lon: number, people: number): MapFrame {
  const half = people >= 1_500_000 ? 11 : people >= 400_000 ? 8 : people >= 80_000 ? 5 : 3; // kilometres to the east and to the west
  const dLon = half / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))), dLat = (half * MAP_HEIGHT) / MAP_WIDTH / 110.57;
  return { south: lat - dLat, west: lon - dLon, north: lat + dLat, east: lon + dLon };
}

type Point = [number, number];
/** Points that do not change the look of a line are dropped. */
export function simpler(line: Point[], slack: number): Point[] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const parts: Point[] = [[0, line.length - 1]];
  while (parts.length) {
    const [from, to] = parts.pop()!;
    const [ax, ay] = line[from]!, [bx, by] = line[to]!;
    const long = Math.hypot(bx - ax, by - ay);
    let far = 0, at = -1;
    for (let i = from + 1; i < to; i++) {
      const [x, y] = line[i]!;
      const away = long ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / long : Math.hypot(x - ax, y - ay);
      if (away > far) { far = away; at = i; }
    }
    if (at > 0 && far > slack) { keep[at] = 1; parts.push([from, at], [at, to]); }
  }
  return line.filter((_, i) => keep[i]);
}

const MAIN = /^(motorway|trunk|primary)$/;
type Way = { type?: unknown; tags?: Record<string, unknown>; geometry?: ({ lat?: unknown; lon?: unknown } | null)[] };
export function drawMap(answer: unknown, frame: MapFrame): CityMap | null {
  const ways = (answer as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(ways)) return null;
  const px = MAP_WIDTH / (frame.east - frame.west), py = MAP_HEIGHT / (frame.north - frame.south);
  const lines: Record<keyof CityMap, Point[][]> = { roads: [], streets: [], water: [] };
  for (const way of ways as Way[]) {
    if (way?.type !== "way" || !Array.isArray(way.geometry)) continue;
    const kind: keyof CityMap = way.tags?.waterway ? "water" : MAIN.test(String(way.tags?.highway)) ? "roads" : "streets";
    let part: Point[] = [];
    const end = () => {
      const line = simpler(part, kind === "streets" ? 2.4 : 1.6);
      let long = 0;
      for (let i = 1; i < line.length; i++) long += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
      if (line.length > 1 && long >= (kind === "streets" ? 14 : 5)) lines[kind].push(line);
      part = [];
    };
    for (const at of way.geometry) {
      const lat = Number(at?.lat), lon = Number(at?.lon);
      const x = (lon - frame.west) * px, y = (frame.north - lat) * py;
      // A point far outside of the sheet breaks the line in two.
      if (!at || !Number.isFinite(x) || !Number.isFinite(y) || x < -60 || y < -60 || x > MAP_WIDTH + 60 || y > MAP_HEIGHT + 60) { end(); continue; }
      part.push([Math.round(x), Math.round(y)]);
    }
    end();
  }
  const path = (all: Point[][], most: number) => {
    let left = most, out = "";
    for (const line of all.sort((a, b) => b.length - a.length)) { if ((left -= line.length) < 0) break; out += line.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(""); }
    return out;
  };
  const map = { roads: path(lines.roads, 3_500), streets: path(lines.streets, 3_500), water: path(lines.water, 900) };
  return map.roads || map.streets ? map : null;
}
