import { mobileError, mobileJson, mobileErrorReply, mobileMutationAllowed, readMobileJson, MobileFailure } from "./http.server";
import { spoken } from "./circle.server";

/** What the sign-in screen of the app needs before there is an account: the documents to accept and whether Google is on. */
export async function loginRead() {
  const [{ readLegalCopy }, { googleConfig }, { authConfigured }] = await Promise.all([import("@/lib/legal/documents.server"), import("@/lib/auth/google-oidc.server"), import("@/lib/auth/server")]);
  const legal = await readLegalCopy();
  // A closed trial of Google is not shown to everyone.
  return { legal, google: googleConfig(authConfigured)?.audience.mode === "public" };
}

/** A forgotten password. The same proof of work and the same mail codes as on the site. */
export async function loginAct(request: Request): Promise<Response> {
  try {
    if (!mobileMutationAllowed(request)) mobileError(403, "Запрос не с доверенного адреса приложения");
    const body = await readMobileJson(request);
    const text = (value: unknown, max: number) => typeof value === "string" && value.length <= max ? value : "";
    const action = body.action;
    if (action !== "reset-code" && action !== "reset") mobileError(400, "Действие не найдено");
    const { verifyCaptcha } = await import("@/lib/security/captcha.server");
    if (!(await verifyCaptcha(text(body.proof, 8_000)))) mobileError(422, "Проверка не прошла. Попробуйте ещё раз");
    return mobileJson(request, await spoken(async () => {
      const codes = await import("@/lib/mail/codes.server");
      if (action === "reset-code") await codes.requestReset(text(body.email, 200));
      else await codes.confirmReset(text(body.email, 200), text(body.code, 12), text(body.password, 256));
      return { ok: true };
    }));
  } catch (error) {
    if (error instanceof MobileFailure) return mobileErrorReply(request, error.status, error.message);
    console.error("[mobile] login", error instanceof Error ? error.name : "");
    return mobileErrorReply(request, 500, "Не получилось. Попробуйте ещё раз");
  }
}
