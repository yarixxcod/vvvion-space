import { allowPush, pushLimitKey } from "@/lib/social/push.server";
import { mobileErrorReply, mobileJson, mobileMutationAllowed, readMobileJson } from "./http.server";

/** No account is needed: an app may fall before anyone signs in. */
export async function mobileCrash(request: Request): Promise<Response> {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  if (!allowPush(pushLimitKey(request, "", "crash"), 20, 60 * 60_000)) return mobileErrorReply(request, 429, "Слишком много запросов");
  try { const { keepCrash } = await import("@/lib/crash/crash.server"); return mobileJson(request, { ok: await keepCrash(await readMobileJson(request)) }); }
  catch { return mobileErrorReply(request, 400, "Отчёт не принят"); }
}
