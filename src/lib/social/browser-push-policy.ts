/** Restrict outgoing requests to the exact HTTPS Chrome Web Push service.
 * Never fetch an arbitrary URL supplied as a subscription.
 */
export function chromePushEndpoint(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048 || /\s/.test(value)) return null;
  return /^https:\/\/fcm\.googleapis\.com\/(?:wp|fcm\/send)\/[A-Za-z0-9_:\-.]+$/.test(value) ? value : null;
}

export function browserPushKey(value: unknown, bytes: number): string | null {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length !== Math.ceil(bytes * 8 / 6)) return null;
  return value;
}
