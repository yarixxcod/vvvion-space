import { getSql } from "@/lib/db";
import { drawMap, frameOf, type CityMap } from "./city-map";

const MIRRORS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const AGENT = "vvvion.space (city outline behind the weather)";
const running = new Map<string, Promise<CityMap | null>>();
const keyOf = (city: string) => city.toLocaleLowerCase("ru").replace(/\s+/g, " ").trim();

async function drawn(city: string): Promise<{ map: CityMap | null; asked: boolean }> {
  const place = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=ru`, { headers: { "user-agent": AGENT }, signal: AbortSignal.timeout(6_000) });
  if (!place.ok) return { map: null, asked: false };
  const at = (await place.json() as { results?: { latitude?: unknown; longitude?: unknown; population?: unknown }[] }).results?.[0];
  const lat = Number(at?.latitude), lon = Number(at?.longitude);
  if (!at || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 80) return { map: null, asked: true };
  const frame = frameOf(lat, lon, Number(at.population) || 0);
  const box = [frame.south, frame.west, frame.north, frame.east].map((side) => side.toFixed(5)).join(",");
  const question = `[out:json][timeout:20][maxsize:67108864];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"](${box});way["waterway"~"^(river|canal)$"](${box}););out tags geom(${box}) qt;`;
  for (const mirror of MIRRORS) try {
    const res = await fetch(mirror, { method: "POST", redirect: "error", headers: { "user-agent": AGENT, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ data: question }), signal: AbortSignal.timeout(24_000) });
    if (!res.ok || Number(res.headers.get("content-length")) > 24_000_000) { await res.body?.cancel(); continue; }
    const text = await res.text();
    if (text.length > 24_000_000) continue;
    return { map: drawMap(JSON.parse(text), frame), asked: true };
  } catch { /* the other one may answer */ }
  return { map: null, asked: false };
}

/** The outline of a city. "late": it is being drawn, ask again in a few seconds. */
export async function cityMap(name: string): Promise<{ map: CityMap | null; late?: true }> {
  const key = keyOf(name).slice(0, 60);
  if (key.length < 2 || !/^[\p{L}\p{N} .,'’()-]+$/u.test(key)) return { map: null };
  const sql = await getSql();
  const [kept] = await sql<{ roads: string; streets: string; water: string; found: boolean }>`
    select roads, streets, water, found from city_maps where key = ${key} and (found or made_at > now() - interval '7 days')`;
  if (kept) return { map: kept.found ? { roads: kept.roads, streets: kept.streets, water: kept.water } : null };
  let work = running.get(key);
  if (!work) {
    // The free source asks for few questions at once: the rest of the cities wait for their next visitor.
    if (running.size >= 2) return { map: null, late: true };
    work = drawn(name.trim().slice(0, 60)).then(async ({ map, asked }) => {
      if (asked) await sql`insert into city_maps (key, name, roads, streets, water, found) values (${key}, ${name.trim().slice(0, 60)}, ${map?.roads ?? ""}, ${map?.streets ?? ""}, ${map?.water ?? ""}, ${map !== null})
        on conflict (key) do update set roads = excluded.roads, streets = excluded.streets, water = excluded.water, found = excluded.found, made_at = now()`;
      return map;
    }).catch(() => null).finally(() => { running.delete(key); });
    running.set(key, work);
  }
  const late = Symbol("late");
  const first = await Promise.race([work, new Promise<typeof late>((done) => setTimeout(() => done(late), 5_000))]);
  return first === late ? { map: null, late: true } : { map: first };
}
