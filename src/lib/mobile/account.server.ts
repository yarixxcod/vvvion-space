import { auth } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { mobileError, mobileErrorReply, mobileJson, mobileMutationAllowed, mobileSession, type MobileActor } from "./http.server";
import { reader, spoken } from "./circle.server";

/** Everything the screens of the profile and the settings show, in one answer. A part that fails is left out, the rest still opens. */
export async function accountRead(actor: MobileActor, request: Request) {
  return spoken(async () => {
    const quiet = async <T>(work: Promise<T>): Promise<T | null> => work.catch(() => null);
    const [cards, facts, codes, awards, gifts, telegram, push, premium, sessions, me] = await Promise.all([
      import("@/lib/social/person-card"), import("@/lib/social/profile-facts"), import("@/lib/mail/codes.server"), import("@/lib/social/achievements"),
      import("@/lib/social/gifts"), import("@/lib/social/telegram.server"), import("@/lib/social/push.server"), import("@/lib/social/premium"), import("@/lib/auth/sessions.server"), mobileSession(request),
    ]);
    const sql = await getSql();
    const [person, about, mail, achievements, inbox, bot, notices, plus, devices, counts] = await Promise.all([
      cards.publicPersonOf(actor.id, actor.id), quiet(facts.readFacts(actor.id)), quiet(codes.readMailStatus(actor.id)), quiet(awards.achievementsOf(actor.id)),
      quiet(gifts.giftsOf(actor.id)), quiet(telegram.readLink(actor.id)), quiet(push.getPushSettings(actor.id)), quiet(premium.readPremium(actor.id)), quiet(sessions.readOwnSessions(actor.id, me?.session.token ?? "")),
      quiet(sql<{ posts: number; friends: number; roles: number }>`select
        (select count(*) from posts where user_id = ${actor.id} and parent_id is null and hidden_at is null)::int as posts,
        (select count(*) from friend_links where status = 'accepted' and (from_id = ${actor.id} or to_id = ${actor.id}))::int as friends,
        0 as roles`),
    ]);
    const second = await quiet(import("@/lib/auth/second-step.server").then((mod) => mod.readSecond(actor.id)));
    const away = await quiet(import("@/lib/social/away.server").then((mod) => mod.readAway(actor.id)));
    // Every character the person may turn on: bought, free for all and opened by Premium.
    const roles = await quiet((await import("@/lib/social/personas")).personaShopOf(actor.id));
    if (counts?.[0] && roles) counts[0].roles = roles.items.filter((item) => item.owned || item.viaPremium).length;
    return { person, facts: about, mail, achievements, gifts: inbox, telegram: bot, push: notices, premium: plus, sessions: devices, counts: counts?.[0] ?? null, second, away };
  });
}

const words = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const secret = (value: unknown) => typeof value === "string" && value.length <= 256 ? value : "";

export async function accountAct(actor: MobileActor, body: Record<string, unknown>, request: Request) {
  const id = actor.id;
  const done = { ok: true } as const;
  return spoken(async () => {
    const codes = await import("@/lib/mail/codes.server");
    const { allowPush } = await import("@/lib/social/push.server");
    /** The app has no captcha: the account itself may try a password only a few times. */
    const guard = () => { if (!allowPush(`account-secret:${id}`, 8, 15 * 60_000)) mobileError(429, "Слишком много попыток. Подождите 15 минут"); };
    switch (body.action) {
      case "name": {
        const name = words(body.name, 48);
        if (!name) mobileError(400, "Напишите логин");
        const sql = await getSql();
        await sql`update "user" set name = ${name}, "updatedAt" = now() where id = ${id}`;
        return { name };
      }
      case "handle": {
        const { handleSaved, normalizeHandle } = await import("@/lib/social/handles");
        return handleSaved(id, typeof body.handle === "string" && body.handle.trim() ? normalizeHandle(body.handle) : "");
      }
      case "facts": { const { factsInput, writeFacts } = await import("@/lib/social/profile-facts"); return writeFacts(id, factsInput(body)); }
      case "cities": { const { cityInput, findCities } = await import("@/lib/social/profile-facts"); return { cities: await findCities(cityInput(body)) }; }
      case "avatar-clear": { const { avatarCleared } = await import("@/lib/social/profile"); return avatarCleared(id); }
      case "mail-code": guard(); await codes.sendConfirm(id); return done;
      case "mail-confirm": guard(); await codes.confirmAddress(id, words(body.code, 12)); return done;
      case "mail-change": guard(); await codes.requestEmailChange(id, words(body.email, 200), secret(body.password)); return done;
      case "mail-change-confirm": guard(); return codes.confirmEmailChange(id, words(body.code, 12));
      case "password": guard(); await codes.changeOwnPassword(id, secret(body.current), secret(body.next)); return done;
      case "second": {
        const { secondAct, secondInput } = await import("@/lib/auth/second-step");
        return secondAct(id, secondInput({ ...body, action: body.step }));
      }
      case "session-drop": {
        const { dropOwnSession } = await import("@/lib/auth/sessions.server");
        if (typeof body.id !== "string" || !body.id || body.id.length > 128) mobileError(404, "Вход не найден");
        return dropOwnSession(id, body.id, (await mobileSession(request))?.session.token ?? "");
      }
      case "session-all": { const { dropAllSessions } = await import("@/lib/security/epoch.server"); await dropAllSessions(id); return done; }
      case "telegram-link": { const { issueLink } = await import("@/lib/social/telegram.server"); return issueLink(id); }
      case "telegram-unlink": { const { forgetLink } = await import("@/lib/social/telegram.server"); await forgetLink(id); return done; }
      case "push-test": { const { pushTest } = await import("@/lib/social/push.server"); return pushTest(id) ? done : mobileError(429, "Слишком часто. Подождите минуту"); }
      case "push-token": {
        const { allowPush, connectPhone, unregisterPushToken } = await import("@/lib/social/push.server");
        if (!allowPush(`push-token:${id}`, 20)) return mobileError(429, "Слишком часто. Подождите минуту");
        if (body.off === true) { await unregisterPushToken(id, typeof body.token === "string" ? body.token : ""); return done; }
        return connectPhone(id, body.token, typeof body.version === "string" ? body.version : "");
      }
      case "push": {
        const { getPushSettings, savePushSettings } = await import("@/lib/social/push.server");
        const now = await getPushSettings(id);
        const next = { ...now };
        for (const key of ["messages", "ai", "subs", "money", "system", "calendar", "preview"] as const) if (typeof body[key] === "boolean") next[key] = body[key];
        for (const key of ["quietFrom", "quietTo"] as const) if (Number.isInteger(body[key]) && Number(body[key]) >= 0 && Number(body[key]) < 24) next[key] = Number(body[key]);
        if (typeof body.timeZone === "string") next.timeZone = body.timeZone;
        await savePushSettings(id, next);
        return getPushSettings(id);
      }
      case "gift-sell": { const { giftInput, giftSold } = await import("@/lib/social/gifts"); return giftSold(id, giftInput(body).id); }
      case "away": {
        const { awayMonths } = await import("@/lib/social/away-core");
        return (await import("@/lib/social/away.server")).saveAway(id, awayMonths(body.months));
      }
      case "delete": {
        guard();
        const session = await mobileSession(request);
        if (!session || !secret(body.password)) mobileError(400, "Введите пароль, чтобы удалить аккаунт");
        try { await auth.api.deleteUser({ headers: session!.headers, body: { password: secret(body.password) } }); }
        catch (error) {
          const text = error instanceof Error ? error.message : "";
          mobileError(422, /password/i.test(text) ? "Пароль не подошёл" : /^[А-ЯЁ]/.test(text) ? text : "Не удалось удалить аккаунт");
        }
        return done;
      }
      default: return mobileError(400, "Действие не найдено");
    }
  });
}

/** The photo of the profile as raw bytes: a small JPEG that is already cut, or a GIF or a video that the server makes into a silent square clip. */
export async function accountAvatar(request: Request): Promise<Response> {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  const { smallBody } = await import("@/lib/social/sticker-packs.server");
  const { avatarSaved } = await import("@/lib/social/profile");
  const { MOTION_BYTES } = await import("@/lib/social/avatar-motion");
  if (/^(?:image\/gif|video\/)/i.test(request.headers.get("content-type") ?? "")) {
    const { allowPush } = await import("@/lib/social/push.server");
    if (!allowPush(`avatar-motion:${userId}`, 12, 60 * 60_000)) return mobileErrorReply(request, 429, "Слишком часто. Попробуйте через час");
    const clip = await smallBody(request, MOTION_BYTES);
    if (!clip) return mobileErrorReply(request, 413, "Файл больше 30 МБ");
    const { makeMotion } = await import("@/lib/social/avatar-motion.server");
    const made = await makeMotion(clip);
    if (!made) return mobileErrorReply(request, 422, "Этот файл не открылся. Подойдёт GIF или MP4");
    try { return mobileJson(request, await avatarSaved(userId, made.still.toString("base64"), made.clip.toString("base64"))); }
    catch (error) { return mobileErrorReply(request, 400, error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Фото не сохранилось"); }
  }
  const bytes = await smallBody(request, 140_000);
  if (!bytes) return mobileErrorReply(request, 413, "Фото слишком большое");
  try { return mobileJson(request, await avatarSaved(userId, Buffer.from(bytes).toString("base64"))); }
  catch (error) { return mobileErrorReply(request, 400, error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Фото не сохранилось"); }
}
