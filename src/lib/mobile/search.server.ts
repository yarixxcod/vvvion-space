import { findPlaces, otherKeys, type SearchAnswer, type SearchLang } from "@/lib/search-core";
import { servicesFor } from "@/lib/services-list";
import { loadAccess } from "@/lib/social/access";
import { mobileError } from "./http.server";

/** The search of the app and its page of services. Without words: where one can go and every service with its cover, so nothing new needs a new version of the app. */
export async function searchFor(actorId: string | null, query: URLSearchParams) {
  const lang: SearchLang = query.get("lang") === "en" ? "en" : query.get("lang") === "kk" ? "kk" : "ru";
  const words = (query.get("q") ?? "").trim(), kind = (query.get("kind") ?? "").slice(0, 20);
  if (words.length > 120) return mobileError(400, "Слишком длинный запрос");
  if (!words) {
    let api = false;
    if (actorId) {
      const [access, { readApiSettings }] = await Promise.all([loadAccess(actorId), import("@/lib/api/settings.server")]);
      api = access.role === "admin" || (await readApiSettings().catch(() => ({ enabled: false }))).enabled;
    }
    return { query: "", turned: "", places: findPlaces("", lang, Boolean(actorId)), services: actorId ? servicesFor(lang, api) : [], groups: [] };
  }
  const answer: SearchAnswer = actorId ? await (await import("@/lib/social/search-all.server")).searchAll(actorId, words, kind) : { query: words, turned: "", groups: [] };
  let places = kind ? [] : findPlaces(words, lang, Boolean(actorId)), turned = answer.turned;
  if (!kind && !places.length && !answer.groups.length && !turned) { const other = otherKeys(words); places = other ? findPlaces(other, lang, Boolean(actorId)) : []; if (places.length) turned = other; }
  else if (turned && !places.length) places = findPlaces(turned, lang, Boolean(actorId));
  return { ...answer, turned, places, services: [] };
}
