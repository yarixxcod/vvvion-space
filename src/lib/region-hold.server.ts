import { createHmac, timingSafeEqual } from "node:crypto";
import { oracleCountry } from "./oracle-geoip.server.ts";
import { cookieValue } from "./region-routing.ts";
import { MAIN_HOST, mirrorRedirect } from "./site-hosts.ts";

export const REGION_HOLD_COOKIE = "__Host-vvvion_region_hold";
const DAY = 24 * 60 * 60 * 1000;
const RELEASE = 3 * DAY;
type Evidence = { from: number; last: number };
type Observation = "regional" | "outside" | "unknown";

function config() {
  const secret = process.env.MIRROR_PROXY_SECRET;
  if (process.env.REGIONAL_MIRROR_ENABLED !== "true" ||
      process.env.GEO_REDIRECT_ENABLED !== "true" || !secret || secret.length < 32 ||
      (!process.env.ORACLE_GEOIP_DB && process.env.VERCEL_ENV !== "production")) return null;
  return secret;
}

function mac(secret: string, value: string) {
  return createHmac("sha256", secret).update("vvvion/region-hold/v1\n").update(value).digest();
}

function read(headers: Headers, secret: string): Evidence | null {
  const raw = cookieValue(headers.get("cookie"), REGION_HOLD_COOKIE);
  const match = raw?.match(/^v1\.(0|[1-9]\d{0,15})\.(0|[1-9]\d{0,15})\.([a-f0-9]{64})$/);
  if (!match) return null;
  const [, a, b, signature] = match;
  if (!timingSafeEqual(mac(secret, a + "." + b), Buffer.from(signature, "hex"))) return null;
  const from = Number(a), last = Number(b);
  return Number.isSafeInteger(from) && Number.isSafeInteger(last) &&
    ((from === 0 && last === 0) || (from > 0 && last >= from && last - from < RELEASE))
    ? { from, last } : null;
}

function cookie(evidence: Evidence | null, secret: string): string {
  const value = evidence ? evidence.from + "." + evidence.last : "";
  const signed = evidence ? "v1." + value + "." + mac(secret, value).toString("hex") : "";
  return REGION_HOLD_COOKIE + "=" + signed + "; Path=/; Max-Age=" +
    (evidence ? "31536000" : "0") + "; Secure; HttpOnly; SameSite=Lax";
}

async function observation(headers: Headers): Promise<Observation> {
  const db = process.env.ORACLE_GEOIP_DB;
  const raw = db ? await oracleCountry(headers, db) : headers.get("x-vercel-ip-country");
  const country = raw?.trim().toUpperCase();
  if (!country || !/^[A-Z]{2}$/.test(country) || /^(XX|ZZ|AP|EU|UN)$/.test(country)) return "unknown";
  return mirrorRedirect({ enabled: true, country, host: MAIN_HOST, countries: process.env.REGIONAL_COUNTRIES })
    ? "regional" : "outside";
}

/** Call only for validated, direct first-party HTTPS traffic, never a mirror proxy request. */
export async function regionAccessHeld(headers: Headers): Promise<boolean> {
  const secret = config();
  if (!secret) return false;
  return read(headers, secret) !== null || await observation(headers) === "regional";
}

/** Advances evidence only on eligible first-party document navigations. */
export async function observeRegionHold(
  headers: Headers,
  now = Date.now(),
): Promise<{ held: boolean; setCookie?: string }> {
  const secret = config();
  if (!secret) return { held: false };
  const prior = read(headers, secret);
  const current = await observation(headers);
  if (current === "regional" || (prior && current === "unknown")) {
    return { held: true, setCookie: cookie({ from: 0, last: 0 }, secret) };
  }
  if (!prior) return { held: false };
  const continuous = prior.from > 0 && now >= prior.last && now - prior.last <= DAY;
  const from = continuous ? prior.from : now;
  if (now - from >= RELEASE) return { held: false, setCookie: cookie(null, secret) };
  return { held: true, setCookie: cookie({ from, last: now }, secret) };
}
