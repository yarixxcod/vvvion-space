import { readFile, stat } from "node:fs/promises";
import { isIP } from "node:net";
import { Reader, type CountryResponse } from "mmdb-lib";

const MAX_DATABASE_BYTES = 32 * 1024 * 1024;
let cached: { path: string; until: number; reader: Promise<Reader<CountryResponse> | undefined> } | undefined;

function loadReader(path: string) {
  const now = Date.now();
  if (cached?.path === path && cached.until > now) return cached.reader;
  const next = {
    path,
    until: now + 5 * 60_000,
    reader: (async () => {
      const file = await stat(path);
      if (!file.isFile() || file.size < 128 || file.size > MAX_DATABASE_BYTES) return undefined;
      return new Reader<CountryResponse>(await readFile(path));
    })().catch(() => undefined),
  };
  cached = next;
  return next.reader;
}

/** On the Oracle deployment Caddy overwrites this one header with the direct
 * socket peer. Do not use this mode on a publicly exposed application port or
 * when Caddy is behind an unconfigured reverse proxy. */
export async function oracleCountry(headers: Headers, path: string): Promise<string | undefined> {
  const ip = headers.get("x-vvvion-client-ip")?.trim();
  if (!ip || !isIP(ip)) return undefined;
  try {
    const raw = (await loadReader(path))?.get(ip)?.country?.iso_code;
    return raw && /^[A-Z]{2}$/.test(raw) ? raw : undefined;
  } catch {
    return undefined;
  }
}
