import { createHash, randomBytes, randomInt } from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware, getAuthoritativeSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { deviceName } from "./device-name";

const codeField = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const desktop = { method: "POST", requireRequest: true } as const;
const codeBody = z.object({ code: codeField });
const ttlSeconds = 120;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
type DesktopRequest = { request?: Request; context: { baseURL: string } };

/** The page of the site itself, in the desktop program or in any browser: another site cannot ask for a code. */
function ownPage(ctx: DesktopRequest) {
  if (ctx.request?.headers.get("origin") !== new URL(ctx.context.baseURL).origin) throw new APIError("FORBIDDEN");
}

function requireMobileBearer(request?: Request) {
  if (!/^Bearer \S+$/i.test(request?.headers.get("authorization") || "") || request?.headers.has("cookie")) {
    throw new APIError("UNAUTHORIZED");
  }
}

export function desktopQrLogin() {
  return {
    id: "vvvion-desktop-qr",
    hooks: {
      after: [{
        matcher: (ctx) => ctx.path === "/desktop-qr/poll",
        // The computer uses the HttpOnly cookie. The mobile bearer is used
        // only to approve the challenge.
        handler: createAuthMiddleware(async (ctx) => {
          ctx.context.responseHeaders?.delete("set-auth-token");
        }),
      }],
    },
    rateLimit: [
      { pathMatcher: (path) => path === "/desktop-qr/start", window: 60, max: 6 },
      { pathMatcher: (path) => path === "/desktop-qr/poll", window: 60, max: 60 },
      { pathMatcher: (path) => ["/desktop-qr/inspect", "/desktop-qr/approve"].includes(path), window: 60, max: 15 },
    ],
    endpoints: {
      desktopQrStart: createAuthEndpoint("/desktop-qr/start", { ...desktop, body: z.object({}) }, async (ctx) => {
        ownPage(ctx);
        if (await getAuthoritativeSessionFromCtx(ctx)) throw new APIError("CONFLICT");
        const code = secret();
        const proof = secret();
        const displayCode = String(randomInt(0, 1_000_000)).padStart(6, "0");
        const sql = await getSql();
        await sql`delete from desktop_qr_challenges where expires_at <= now()`;
        await sql`
          insert into desktop_qr_challenges (code_hash, proof_hash, display_code, device, expires_at)
          values (${digest(code)}, ${digest(proof)}, ${displayCode}, ${deviceName(ctx.request?.headers.get("user-agent") || "")}, now() + interval '120 seconds')
        `;
        ctx.setHeader("Cache-Control", "no-store");
        return ctx.json({ code, proof, displayCode, ttlSeconds });
      }),
      desktopQrInspect: createAuthEndpoint("/desktop-qr/inspect", { ...desktop, body: codeBody }, async (ctx) => {
        requireMobileBearer(ctx.request);
        const current = await getAuthoritativeSessionFromCtx(ctx);
        if (!current) throw new APIError("UNAUTHORIZED");
        const sql = await getSql();
        const [row] = await sql<{ display_code: string; device: string }>`
          select display_code, device from desktop_qr_challenges
          where code_hash = ${digest(ctx.body.code)} and expires_at > now() and approved_session_id is null
        `;
        if (!row) throw new APIError("NOT_FOUND");
        ctx.setHeader("Cache-Control", "no-store");
        return ctx.json({ displayCode: row.display_code, accountName: current.user.name, device: row.device });
      }),
      desktopQrApprove: createAuthEndpoint("/desktop-qr/approve", { ...desktop, body: codeBody.extend({
        displayCode: z.string().regex(/^\d{6}$/),
      }) }, async (ctx) => {
        requireMobileBearer(ctx.request);
        const current = await getAuthoritativeSessionFromCtx(ctx);
        if (!current) throw new APIError("UNAUTHORIZED");
        const sql = await getSql();
        const [row] = await sql`
          update desktop_qr_challenges set approved_session_id = ${current.session.id}
          where code_hash = ${digest(ctx.body.code)} and display_code = ${ctx.body.displayCode}
            and expires_at > now() and approved_session_id is null
          returning code_hash
        `;
        if (!row) throw new APIError("NOT_FOUND");
        ctx.setHeader("Cache-Control", "no-store");
        return ctx.json({ approved: true });
      }),
      desktopQrPoll: createAuthEndpoint("/desktop-qr/poll", { ...desktop, body: codeBody.extend({
        proof: codeField,
        /** Hold the answer for a few seconds, so the computer signs in the moment the phone agrees. */
        wait: z.boolean().optional(),
      }) }, async (ctx) => {
        ownPage(ctx);
        if (await getAuthoritativeSessionFromCtx(ctx)) throw new APIError("CONFLICT");
        const sql = await getSql();
        const codeHash = digest(ctx.body.code);
        const proofHash = digest(ctx.body.proof);
        const until = Date.now() + (ctx.body.wait ? 8_000 : 0);
        ctx.setHeader("Cache-Control", "no-store");
        // Deletion and the source session check happen in one statement. Only
        // one request may exchange this approval for a session.
        let approval: { user_id: string } | undefined;
        for (;;) {
          [approval] = await sql<{ user_id: string }>`
            delete from desktop_qr_challenges as challenge using "session" as source
          where challenge.code_hash = ${codeHash} and challenge.proof_hash = ${proofHash}
            and challenge.expires_at > now() and challenge.approved_session_id = source.id
            and source."expiresAt" > now()
          returning source."userId" as user_id
        `;
          if (approval) break;
          const [pending] = await sql`
            select 1 from desktop_qr_challenges
            where code_hash = ${codeHash} and proof_hash = ${proofHash} and expires_at > now()
          `;
          if (!pending) throw new APIError("NOT_FOUND");
          if (Date.now() >= until || ctx.request?.signal.aborted) return ctx.json({ status: "pending" });
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        const user = await ctx.context.internalAdapter.findUserById(approval.user_id);
        if (!user) throw new APIError("NOT_FOUND");
        const session = await ctx.context.internalAdapter.createSession(user.id);
        if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ status: "signed-in" });
      }),
    },
  } satisfies BetterAuthPlugin;
}
