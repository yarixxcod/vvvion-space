/** Reserved IDs keep internal providers out of every public catalogue. No schema migration. */
export const SERVICE_PREFIX = "service:";
export const FEED_MODERATION_MODEL = "service:moderation:feed";
export type ServicePurpose = "chat" | "embedding" | "rerank" | "internal" | "moderation";
export function isServiceModel(name: string) {
  return name.toLowerCase().startsWith(SERVICE_PREFIX);
}
export function servicePurpose(name: string): ServicePurpose {
  if (name === FEED_MODERATION_MODEL) return "moderation";
  const kind = name.split(":")[1];
  return isServiceModel(name) && ["embedding", "rerank", "internal"].includes(kind)
    ? (kind as ServicePurpose)
    : isServiceModel(name)
      ? "internal"
      : "chat";
}
export function serviceModelName(name: string, purpose: ServicePurpose) {
  if (purpose === "moderation") return FEED_MODERATION_MODEL;
  const base = name.replace(/^service:[^:]+:/i, "");
  return purpose === "chat" ? base : `service:${purpose}:${base}`.slice(0, 80);
}
