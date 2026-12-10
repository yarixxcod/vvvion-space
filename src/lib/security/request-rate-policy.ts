export function authRatePolicy(url: string, method: string): { lane: string; limit: number } {
  let pathname = new URL(url).pathname;
  try { pathname = decodeURIComponent(pathname); } catch { /* invalid routes fall into a shared bucket */ }
  const path = pathname.replace(/^\/api\/auth/i, "").replace(/\/+$/, "").toLowerCase();
  if (path === "/sign-in/email") return { lane: "password-login", limit: 35 };
  if (path === "/sign-up/email") return { lane: "signup", limit: 10 };
  if (path === "/vvvion-google/status" && method === "GET") return { lane: "google-status", limit: 100 };
  if (path.startsWith("/vvvion-google/")) return { lane: "google-auth", limit: 24 };
  if (path === "/desktop-qr/poll") return { lane: "qr-poll", limit: 450 };
  if (path.startsWith("/desktop-qr/")) return { lane: "qr-action", limit: 60 };
  if (path === "/get-session" && method === "GET") return { lane: "session-read", limit: 400 };
  if (/(password|verification|verify-email|email-otp)/.test(path)) return { lane: "recovery", limit: 30 };
  return { lane: "other", limit: 150 };
}
