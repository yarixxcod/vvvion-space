import { MAIN_ORIGIN } from "../site-hosts.ts";

export const GOOGLE_AUTH_PATH = "/api/auth/vvvion-google";
export const GOOGLE_CALLBACK = MAIN_ORIGIN + GOOGLE_AUTH_PATH + "/callback";
export const GOOGLE_MAIL_CODE = /^\d{6}$/;

export function googleCanonicalRequest(input: {
  url: string; method: string; origin: string | null; mirrored: boolean;
}) {
  return !input.mirrored && URL.canParse(input.url) && new URL(input.url).origin === MAIN_ORIGIN &&
    (input.method === "GET" || (input.method === "POST" && input.origin === MAIN_ORIGIN));
}

export function googleClaims(claims: Record<string, unknown>, nonce: string, clientId: string) {
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (claims.nonce !== nonce || claims.email_verified !== true ||
      (claims.azp !== undefined && claims.azp !== clientId) ||
      typeof claims.sub !== "string" || !/^[A-Za-z0-9_-]{1,255}$/.test(claims.sub) ||
      email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const name = typeof claims.name === "string" ? claims.name.trim().slice(0, 40) : "";
  return { subject: claims.sub, email, name: name || email.split("@")[0].slice(0, 40) };
}

export type GoogleAudience = { mode: "public" } | { mode: "pilot"; emails: ReadonlySet<string> };

export function googleAudience(rawEmails: string | undefined, publicEnabled: boolean): GoogleAudience | null {
  if (rawEmails?.trim()) {
    const emails = rawEmails.split(",").map((email) => email.trim().toLowerCase());
    if (emails.length > 100 || emails.some((email) =>
      email.length > 120 || !/^[^\s@*,]+@[^\s@*,]+\.[^\s@*,]+$/.test(email))) return null;
    return { mode: "pilot", emails: new Set(emails) };
  }
  return publicEnabled ? { mode: "public" } : null;
}

export function googleEmailAllowed(audience: GoogleAudience, email: string) {
  return audience.mode === "public" || audience.emails.has(email);
}
