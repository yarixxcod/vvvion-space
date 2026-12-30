/** Reserved IDs keep internal providers out of every public catalogue. No schema migration. */
export const SERVICE_PREFIX = "service:";
export const FEED_MODERATION_MODEL = "service:moderation:feed";
/** Sees a picture and answers with the code of a look for the pet (src/lib/pet/look-core.ts). */
export const PET_LOOK_MODEL = "service:look:pet";
export type ServicePurpose = "chat" | "embedding" | "rerank" | "internal" | "moderation" | "look";
export function isServiceModel(name: string) {
  return name.toLowerCase().startsWith(SERVICE_PREFIX);
}
export function servicePurpose(name: string): ServicePurpose {
  if (name === FEED_MODERATION_MODEL) return "moderation";
  if (name === PET_LOOK_MODEL) return "look";
  const kind = name.split(":")[1];
  return isServiceModel(name) && ["embedding", "rerank", "internal"].includes(kind)
    ? (kind as ServicePurpose)
    : isServiceModel(name)
      ? "internal"
      : "chat";
}
export function serviceModelName(name: string, purpose: ServicePurpose) {
  if (purpose === "moderation") return FEED_MODERATION_MODEL;
  if (purpose === "look") return PET_LOOK_MODEL;
  const base = name.replace(/^service:[^:]+:/i, "");
  return purpose === "chat" ? base : `service:${purpose}:${base}`.slice(0, 80);
}
