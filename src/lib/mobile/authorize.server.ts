import { auth } from "@/lib/auth/server";
import { assertSameSiteRequest, CrossSiteRequestError } from "@/lib/auth/isolation.server";
import { assertActive } from "@/lib/social/access";
import { allowPush, pushLimitKey } from "@/lib/social/push.server";
import { MobileError } from "./http";

export async function authorizeMobile(request: Request) {
  try {
    assertSameSiteRequest();
  } catch (error) {
    if (error instanceof CrossSiteRequestError) throw new MobileError("forbidden");
    throw error;
  }
  const cookie = request.headers.get("Cookie");
  if (!cookie) throw new MobileError("unauthorized");

  const session = await auth.api.getSession({ headers: new Headers({ Cookie: cookie }) });
  if (!session?.user.id) throw new MobileError("unauthorized");
  if (!allowPush(pushLimitKey(request, session.user.id, "mobile-v1"), 120)) {
    throw new MobileError("rate_limited");
  }
  try {
    await assertActive(session.user.id);
  } catch {
    throw new MobileError("forbidden");
  }
  return session.user;
}
