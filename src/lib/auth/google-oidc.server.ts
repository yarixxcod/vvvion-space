import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware, getAuthoritativeSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { getSql, withTransaction } from "@/lib/db";
import { mirrorContext } from "@/lib/mirror-identity.server";
import { MAIN_HOST, MAIN_ORIGIN, MIRROR_HOST } from "@/lib/site-hosts";
import { secureFirstPartyTransport } from "@/lib/mobile/backend-host";
import { mailHtml, mailSubject, mailText } from "@/lib/mail/template.server";
import { sendMail } from "@/lib/mail/smtp.server";
import { GOOGLE_CALLBACK, GOOGLE_MAIL_CODE, googleAudience, googleCanonicalRequest, googleClaims, googleEmailAllowed, type GoogleAudience } from "./google-oidc-policy";
import { safeAppPath } from "./safe-path";

const cookie = "__Host-vvvion-google-oidc";
const cookieOptions = { path: "/", secure: true, httpOnly: true, sameSite: "lax" } as const;
const provider = "vvvion-google";
const random = () => randomBytes(32).toString("base64url");
const sha = (value: string) => createHash("sha256").update(value).digest("base64url");
const keyed = (key: string, ...values: string[]) => createHmac("sha256", key).update(JSON.stringify(values)).digest("hex");
const get = { method: "GET", requireRequest: true } as const;
const post = { method: "POST", requireRequest: true } as const;
const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), { timeoutDuration: 7000 });
const tokenShape = /^[A-Za-z0-9_-]{43}$/;
const structuredError = (status: "BAD_REQUEST" | "FORBIDDEN" | "CONFLICT" | "NOT_FOUND" | "TOO_MANY_REQUESTS" | "SERVICE_UNAVAILABLE", message: string) => new APIError(status, { message });

type StartConfig = { clientId: string; clientSecret: string; mailKey: string; audience: GoogleAudience };
type Pending = {
  id: string; next_path: string; register: boolean; legal_version: string | null;
  subject: string; email: string; name: string;
};
type BeforeExchange = Pick<Pending, "id" | "next_path" | "register" | "legal_version"> & { verifier: string; nonce: string | null };
type HeaderContext = { request?: Request; getCookie: (name: string) => string | null; setHeader: (key: string, value: string) => void };

export function googleConfig(authEnabled: boolean): StartConfig | null {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const mailKey = process.env.BETTER_AUTH_SECRET?.trim();
  const audience = googleAudience(process.env.GOOGLE_OAUTH_TEST_EMAILS, process.env.GOOGLE_OAUTH_PUBLIC_ENABLED === "true");
  return authEnabled && clientId && clientSecret && mailKey && audience && process.env.RESEND_API_KEY?.trim()
    ? { clientId, clientSecret, mailKey, audience }
    : null;
}

async function allowed(request?: Request) {
  if (!request || !secureFirstPartyTransport(request, MAIN_HOST)) return false;
  // Oracle terminates TLS in Caddy; the transport check above binds forwarded
  // HTTPS to the trusted socket rather than trusting a browser header.
  const url = new URL(request.url);
  url.protocol = "https:";
  if (!googleCanonicalRequest({
    url: url.href, method: request.method, origin: request.headers.get("origin"),
    mirrored: Boolean(mirrorContext.getStore()),
  })) return false;
  const { regionAccessHeld } = await import("@/lib/region-hold.server");
  return !(await regionAccessHeld(request.headers));
}

async function assertAllowed(ctx: HeaderContext) {
  ctx.setHeader("Cache-Control", "no-store");
  if (!(await allowed(ctx.request))) throw structuredError("FORBIDDEN", "GOOGLE_UNAVAILABLE");
}

function browserId(ctx: HeaderContext): string {
  const token = ctx.getCookie(cookie) ?? "";
  if (!tokenShape.test(token)) throw structuredError("NOT_FOUND", "GOOGLE_RESTART");
  return sha(token);
}

async function currentLegalId() {
  const sql = await getSql();
  const [row] = await sql<{ id: string }>`
    select id from legal_versions where published_at is not null order by published_at desc, id desc limit 1
  `;
  return row?.id ?? null;
}

async function linkedUser(subject: string) {
  const sql = await getSql();
  const [account] = await sql<{ user_id: string }>`
    select "userId" as user_id from account where "providerId" = ${provider} and "accountId" = ${subject}
  `;
  return account?.user_id;
}

async function sendVerification(id: string, email: string, config: StartConfig, deliver: typeof sendMail) {
  if (!googleEmailAllowed(config.audience, email)) throw structuredError("FORBIDDEN", "GOOGLE_PILOT_ONLY");
  const key = config.mailKey;
  const sql = await getSql();
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const codeHash = keyed(key, "google-code", id, code);
  const recipientHash = keyed(key, "google-recipient", email);
  const issued = await withTransaction(async (tx) => {
    const [rate] = await tx`
      insert into google_oidc_mail_rate (recipient_hash, window_start, last_sent, sent)
      values (${recipientHash}, now(), now(), 1)
      on conflict (recipient_hash) do update
      set window_start = case when google_oidc_mail_rate.window_start <= now() - interval '1 hour' then now() else google_oidc_mail_rate.window_start end,
          last_sent = now(),
          sent = case when google_oidc_mail_rate.window_start <= now() - interval '1 hour' then 1 else google_oidc_mail_rate.sent + 1 end
      where google_oidc_mail_rate.last_sent <= now() - interval '45 seconds'
        and (google_oidc_mail_rate.sent < 5 or google_oidc_mail_rate.window_start <= now() - interval '1 hour')
      returning recipient_hash
    `;
    if (!rate) return false;
    const [row] = await tx`
      update google_oidc_pending set code_hash = ${codeHash}
      where id = ${id} and email = ${email} and attempts < 5 and expires_at > now()
      returning id
    `;
    if (!row) throw structuredError("NOT_FOUND", "GOOGLE_RESTART");
    return true;
  });
  if (!issued) throw structuredError("TOO_MANY_REQUESTS", "GOOGLE_MAIL_LIMIT");
  try {
    await deliver({ to: email, subject: mailSubject("google"), text: mailText("google", code), html: mailHtml("google", code) });
  } catch {
    await sql`update google_oidc_pending set code_hash = null where id = ${id} and code_hash = ${codeHash}`;
    throw structuredError("SERVICE_UNAVAILABLE", "GOOGLE_MAIL_FAILED");
  }
}

async function exchange(code: string, flow: BeforeExchange, config: StartConfig) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      code, grant_type: "authorization_code", client_id: config.clientId,
      client_secret: config.clientSecret, redirect_uri: GOOGLE_CALLBACK, code_verifier: flow.verifier,
    }),
  });
  if (!r.ok) return null;
  const body = await r.json() as { id_token?: unknown };
  if (typeof body.id_token !== "string" || body.id_token.length > 20_000 || !flow.nonce) return null;
  const { payload } = await jwtVerify(body.id_token, keys, {
    algorithms: ["RS256"], issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: config.clientId, maxTokenAge: "10 min", requiredClaims: ["sub", "iat", "exp", "nonce"],
  });
  return googleClaims(payload, flow.nonce, config.clientId);
}

async function redeem(id: string, code: string, config: StartConfig) {
  const codeHash = keyed(config.mailKey, "google-code", id, code);
  return withTransaction(async (sql) => {
    // Wrong-code attempts commit. Any successful account mutation and code
    // consumption share the same transaction; no partial new account.
    const [row] = await sql<Pending & { correct: boolean }>`
      update google_oidc_pending set attempts = attempts + 1
      where id = ${id} and expires_at > now() and attempts < 5 and code_hash is not null
      returning id, next_path, register, legal_version, subject, email, name, code_hash = ${codeHash} as correct
    `;
    if (!row?.correct || !googleEmailAllowed(config.audience, row.email)) return null;
    const [known] = await sql<{ user_id: string }>`
      select "userId" as user_id from account where "providerId" = ${provider} and "accountId" = ${row.subject}
    `;
    let userId = known?.user_id;
    if (!userId) {
      const byEmail = await sql<{ id: string; verified: boolean }>`
        select id, "emailVerified" as verified from "user" where lower(email) = ${row.email} for update
      `;
      if (byEmail.length > 1) return { conflict: true } as const;
      const [existing] = byEmail;
      if (existing) {
        // Never attach to a local unverified profile, whose password may
        // predate the real mailbox owner. Recovery stays in the existing UI.
        if (!existing.verified) return { conflict: true } as const;
        userId = existing.id;
      } else {
        const [legal] = await sql<{ id: string }>`
          select id from legal_versions where published_at is not null order by published_at desc, id desc limit 1
        `;
        if (!row.register || (legal?.id ?? null) !== row.legal_version) return { conflict: true } as const;
        userId = randomUUID();
        await sql`
          insert into "user" (id, name, email, "emailVerified", legal_version_id, legal_accepted_at)
          values (${userId}, ${row.name}, ${row.email}, true, ${row.legal_version}, case when ${Boolean(row.legal_version)} then now() else null end)
        `;
      }
      // Unique user and subject indexes also protect concurrent callbacks.
      await sql`
        insert into account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
        values (${randomUUID()}, ${row.subject}, ${provider}, ${userId}, now(), now())
      `;
    }
    await sql`delete from google_oidc_pending where id = ${id}`;
    return { userId, next: row.next_path };
  });
}

// Injection points are used by the synthetic integration test only; production
// always exchanges with Google and sends through the configured mail service.
export function vvvionGoogle(config: StartConfig | null, deps = { exchange, deliver: sendMail }) {
  const googlePaths = ["/sign-in/oauth2", "/oauth2/link"];
  return {
    id: "vvvion-google-web",
    hooks: {
      before: [{
        matcher: (ctx) => ctx.path === "/oauth2/callback/:providerId" || googlePaths.includes(ctx.path || ""),
        handler: createAuthMiddleware(async (ctx) => {
          const id = ctx.params?.providerId ?? (ctx.body as { providerId?: string } | undefined)?.providerId;
          const mirror = mirrorContext.getStore() ||
            (ctx.request && new URL(ctx.request.url).hostname === MIRROR_HOST) ||
            new URL(ctx.context.baseURL).hostname === MIRROR_HOST;
          if (id === "grok-google" && (mirror || (ctx.request &&
              new URL(ctx.request.url).host === MAIN_HOST && !(await allowed(ctx.request))))) {
            throw structuredError("FORBIDDEN", "GOOGLE_UNAVAILABLE");
          }
        }),
      }],
      after: [{
        matcher: (ctx) => ctx.path?.startsWith("/vvvion-google/") === true,
        handler: createAuthMiddleware(async (ctx) => {
          ctx.context.responseHeaders?.delete("set-auth-token");
          ctx.setHeader("Cache-Control", "no-store");
          ctx.setHeader("Referrer-Policy", "no-referrer");
        }),
      }],
    },
    rateLimit: [{ pathMatcher: (path) => path.startsWith("/vvvion-google/") && path !== "/vvvion-google/status", window: 60, max: 18 }],
    endpoints: {
      googleWebStatus: createAuthEndpoint("/vvvion-google/status", get, async (ctx) => {
        ctx.setHeader("Cache-Control", "no-store");
        if (!config || !(await allowed(ctx.request))) return ctx.json({ available: false });
        const token = ctx.getCookie(cookie) ?? "";
        if (!tokenShape.test(token)) return ctx.json({ available: true, pending: false });
        const sql = await getSql();
        const [row] = await sql<{ code_hash: string | null }>`
          select code_hash from google_oidc_pending where id = ${sha(token)} and subject is not null and attempts < 5 and expires_at > now()
        `;
        return ctx.json({ available: true, pending: Boolean(row), sent: Boolean(row?.code_hash) });
      }),
      googleWebStart: createAuthEndpoint("/vvvion-google/start", {
        ...post, body: z.object({ register: z.boolean(), legal: z.string().max(100).nullable(), next: z.string().max(2000).optional() }),
      }, async (ctx) => {
        await assertAllowed(ctx);
        if (!config) throw structuredError("NOT_FOUND", "GOOGLE_UNAVAILABLE");
        if (await getAuthoritativeSessionFromCtx(ctx)) throw structuredError("CONFLICT", "GOOGLE_ALREADY_SIGNED_IN");
        const legal = ctx.body.register ? await currentLegalId() : null;
        if (ctx.body.register && legal !== ctx.body.legal) throw structuredError("BAD_REQUEST", "LEGAL_VERSION_REQUIRED");
        const token = random(), state = random(), verifier = random(), nonce = random();
        const sql = await getSql();
        await sql`delete from google_oidc_pending where expires_at <= now() or id = ${sha(ctx.getCookie(cookie) || "")}`;
        await sql`delete from google_oidc_mail_rate where last_sent < now() - interval '2 hours'`;
        await sql`
          insert into google_oidc_pending (id, state_hash, verifier, nonce, next_path, register, legal_version, expires_at)
          values (${sha(token)}, ${sha(state)}, ${verifier}, ${nonce}, ${safeAppPath(ctx.body.next)}, ${ctx.body.register}, ${legal}, now() + interval '10 minutes')
        `;
        ctx.setCookie(cookie, token, { ...cookieOptions, maxAge: 600 });
        const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        url.search = new URLSearchParams({
          client_id: config.clientId, redirect_uri: GOOGLE_CALLBACK, scope: "openid email profile",
          response_type: "code", state, nonce, code_challenge: sha(verifier), code_challenge_method: "S256", prompt: "select_account",
        }).toString();
        return ctx.json({ url: url.toString() });
      }),
      googleWebCallback: createAuthEndpoint("/vvvion-google/callback", {
        ...get, query: z.object({ code: z.string().max(4096).optional(), state: z.string().max(100).optional(), error: z.string().max(150).optional() }),
      }, async (ctx) => {
        const login = (message: string) => ctx.redirect(MAIN_ORIGIN + "/login?google=" + message);
        if (!config || !(await allowed(ctx.request))) throw login("unavailable");
        if (await getAuthoritativeSessionFromCtx(ctx)) throw login("cancelled");
        if (!ctx.query?.code || !ctx.query.state || ctx.query.error) throw login("cancelled");
        let id: string;
        try { id = browserId(ctx); } catch { throw login("restart"); }
        const sql = await getSql();
        const flow = await withTransaction(async (tx) => {
          const [row] = await tx<BeforeExchange>`
            select id, next_path, register, legal_version, verifier, nonce from google_oidc_pending
            where id = ${id} and state_hash = ${sha(ctx.query!.state!)} and expires_at > now()
            for update
          `;
          if (row) await tx`update google_oidc_pending set state_hash = null, verifier = null, nonce = null where id = ${id}`;
          return row;
        });
        if (!flow) throw login("restart");
        const identity = await deps.exchange(ctx.query.code, flow, config).catch(() => null);
        if (!identity) throw login("failed");
        if (!googleEmailAllowed(config.audience, identity.email)) {
          await sql`delete from google_oidc_pending where id = ${id}`;
          ctx.setCookie(cookie, "", { ...cookieOptions, maxAge: 0 });
          throw login("pilot");
        }
        const userId = await linkedUser(identity.subject);
        if (userId) {
          const user = await ctx.context.internalAdapter.findUserById(userId);
          if (!user) throw login("failed");
          const session = await ctx.context.internalAdapter.createSession(user.id);
          if (!session) throw login("failed");
          await sql`delete from google_oidc_pending where id = ${id}`;
          ctx.setCookie(cookie, "", { ...cookieOptions, maxAge: 0 });
          await setSessionCookie(ctx, { session, user });
          throw ctx.redirect(MAIN_ORIGIN + safeAppPath(flow.next_path));
        }
        if (!flow.register) {
          const [existing] = await sql`select 1 from "user" where lower(email) = ${identity.email} and "emailVerified" = true`;
          if (!existing) throw login("signup");
        }
        await sql`
          update google_oidc_pending set subject = ${identity.subject}, email = ${identity.email}, name = ${identity.name},
            expires_at = now() + interval '15 minutes' where id = ${id}
        `;
        ctx.setCookie(cookie, ctx.getCookie(cookie)!, { ...cookieOptions, maxAge: 900 });
        try {
          await sendVerification(id, identity.email, config, deps.deliver);
        } catch {
          throw login("mail");
        }
        throw login("verify");
      }),
      googleWebResend: createAuthEndpoint("/vvvion-google/resend", { ...post, body: z.object({}) }, async (ctx) => {
        await assertAllowed(ctx);
        if (!config) throw structuredError("NOT_FOUND", "GOOGLE_UNAVAILABLE");
        const id = browserId(ctx), sql = await getSql();
        const [row] = await sql<{ email: string }>`
          select email from google_oidc_pending where id = ${id} and subject is not null and attempts < 5 and expires_at > now()
        `;
        if (!row) throw structuredError("NOT_FOUND", "GOOGLE_RESTART");
        await sendVerification(id, row.email, config, deps.deliver);
        return ctx.json({ sent: true });
      }),
      googleWebVerify: createAuthEndpoint("/vvvion-google/verify", { ...post, body: z.object({ code: z.string().regex(GOOGLE_MAIL_CODE) }) }, async (ctx) => {
        await assertAllowed(ctx);
        if (!config) throw structuredError("NOT_FOUND", "GOOGLE_UNAVAILABLE");
        if (await getAuthoritativeSessionFromCtx(ctx)) throw structuredError("CONFLICT", "GOOGLE_ALREADY_SIGNED_IN");
        const result = await redeem(browserId(ctx), ctx.body.code, config).catch((error: unknown) => {
          if ((error as { code?: string }).code === "23505") throw structuredError("CONFLICT", "GOOGLE_ACCOUNT_CONFLICT");
          throw structuredError("SERVICE_UNAVAILABLE", "GOOGLE_RESTART");
        });
        if (!result) throw structuredError("BAD_REQUEST", "GOOGLE_INVALID_CODE");
        if ("conflict" in result) throw structuredError("CONFLICT", "GOOGLE_ACCOUNT_CONFLICT");
        const user = await ctx.context.internalAdapter.findUserById(result.userId);
        if (!user) throw structuredError("NOT_FOUND", "GOOGLE_RESTART");
        const session = await ctx.context.internalAdapter.createSession(user.id);
        if (!session) throw structuredError("SERVICE_UNAVAILABLE", "GOOGLE_RESTART");
        ctx.setCookie(cookie, "", { ...cookieOptions, maxAge: 0 });
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ next: result.next });
      }),
    },
  } satisfies BetterAuthPlugin;
}
