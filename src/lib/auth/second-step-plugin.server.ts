import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { verifyCaptcha } from "@/lib/security/captcha.server";
import { clearLoginGuard, loginDelay, noteLoginFailure, waitText } from "@/lib/security/login-guard.server";
import { deviceTrusted, mailTicket, openTicket, passTicket, secondWays, TRUST_DAYS, trustDevice } from "./second-step.server";

const TRUST = "__Host-vvvion.trust";
const cookie = { path: "/", secure: true, httpOnly: true, sameSite: "lax" as const };
const ticket = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const post = { method: "POST", requireRequest: true } as const;
/** Words written for people go out as they are, anything else in general ones. */
const said = (error: unknown): never => {
  if (error instanceof APIError) throw error;
  const text = error instanceof Error ? error.message : "";
  throw new APIError("BAD_REQUEST", { message: /^[А-ЯЁ]/.test(text) ? text : "Не получилось. Попробуйте ещё раз", code: "SECOND_STEP_REFUSED" });
};
type Ctx = { request?: Request; headers?: Headers; context: { baseURL: string } };
/** Only our own page and our own app may ask; a foreign page has another origin. */
function ownOrigin(ctx: Ctx) {
  const origin = (ctx.headers ?? ctx.request?.headers)?.get("origin");
  if (origin !== new URL(ctx.context.baseURL).origin && origin !== new URL(ctx.request?.url ?? ctx.context.baseURL).origin) throw new APIError("FORBIDDEN");
}

/**
 * After the right password of a person with a second step there is no session yet: only a ticket for ten minutes.
 * It becomes a session when the code is right. Must stand before `bearer()`, which hands the session out in a header.
 */
export function vvvionSecondStep() {
  return {
    id: "vvvion-second-step",
    hooks: {
      after: [{
        matcher: (ctx) => ctx.path === "/sign-in/email",
        handler: createAuthMiddleware(async (ctx) => {
          const made = ctx.context.newSession;
          if (!made) return;
          const ways = await secondWays(made.user.id, "password");
          if (!ways || await deviceTrusted(made.user.id, ctx.getCookie(TRUST) ?? "")) return;
          await ctx.context.internalAdapter.deleteSession(made.session.token);
          deleteSessionCookie(ctx, true);
          ctx.context.newSession = null;
          return ctx.json({ secondStep: true, ticket: await openTicket(made.user.id, "password"), ways, message: "Нужен код второго шага" });
        }),
      }],
    },
    rateLimit: [
      { pathMatcher: (path) => path === "/second-step/pass" || path === "/mail-in/finish", window: 60, max: 12 },
      { pathMatcher: (path) => path === "/second-step/mail" || path === "/mail-in/start", window: 60, max: 6 },
    ],
    endpoints: {
      secondStepMail: createAuthEndpoint("/second-step/mail", { ...post, body: z.object({ ticket }) }, async (ctx) => {
        ownOrigin(ctx);
        await mailTicket(ctx.body.ticket).catch(said);
        return ctx.json({ ok: true });
      }),
      secondStepPass: createAuthEndpoint("/second-step/pass", { ...post, body: z.object({ ticket, way: z.enum(["app", "mail", "spare"]), code: z.string().min(4).max(40), trust: z.boolean().optional() }) }, async (ctx) => {
        ownOrigin(ctx);
        const userId = await passTicket(ctx.body.ticket, ctx.body.way, ctx.body.code).catch(said);
        const user = await ctx.context.internalAdapter.findUserById(userId);
        const session = user && await ctx.context.internalAdapter.createSession(user.id);
        if (!user || !session) throw new APIError("INTERNAL_SERVER_ERROR");
        if (ctx.body.trust) ctx.setCookie(TRUST, await trustDevice(user.id), { ...cookie, maxAge: TRUST_DAYS * 86_400 });
        await setSessionCookie(ctx, { session, user });
        ctx.setHeader("Cache-Control", "no-store");
        return ctx.json({ ok: true, user: { id: user.id, name: user.name } });
      }),
      /** Signing in without a password: a code by mail. */
      mailInStart: createAuthEndpoint("/mail-in/start", { ...post, body: z.object({ email: z.string().min(3).max(200) }) }, async (ctx) => {
        ownOrigin(ctx);
        if (!(await verifyCaptcha((ctx.headers ?? ctx.request?.headers)?.get("x-captcha") ?? ""))) throw new APIError("BAD_REQUEST", { message: "Подтвердите, что вы не робот." });
        const { sendLoginCode } = await import("@/lib/mail/codes.server");
        await sendLoginCode(ctx.body.email).catch(said);
        return ctx.json({ ok: true });
      }),
      mailInFinish: createAuthEndpoint("/mail-in/finish", { ...post, body: z.object({ email: z.string().min(3).max(200), code: z.string().min(6).max(12) }) }, async (ctx) => {
        ownOrigin(ctx);
        const email = ctx.body.email.trim().toLowerCase(), wait = await loginDelay(email);
        if (wait > 0) throw new APIError("TOO_MANY_REQUESTS", { message: waitText(wait) });
        const { takeLoginCode } = await import("@/lib/mail/codes.server");
        const userId = await takeLoginCode(email, ctx.body.code).catch(async (error: unknown) => { await noteLoginFailure(email); return said(error); });
        await clearLoginGuard(email);
        const ways = await secondWays(userId, "mail");
        ctx.setHeader("Cache-Control", "no-store");
        if (ways && !(await deviceTrusted(userId, ctx.getCookie(TRUST) ?? ""))) {
          // The mail was the first step already: alone it must not open a protected account.
          if (!ways.length || ways.every((way) => way === "spare")) throw new APIError("FORBIDDEN", { message: "У аккаунта включён код по почте вторым шагом. Войдите с паролем", code: "PASSWORD_NEEDED" });
          return ctx.json({ secondStep: true, ticket: await openTicket(userId, "mail"), ways });
        }
        const user = await ctx.context.internalAdapter.findUserById(userId);
        const session = user && await ctx.context.internalAdapter.createSession(user.id);
        if (!user || !session) throw new APIError("INTERNAL_SERVER_ERROR");
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ ok: true, user: { id: user.id, name: user.name } });
      }),
    },
  } satisfies BetterAuthPlugin;
}
