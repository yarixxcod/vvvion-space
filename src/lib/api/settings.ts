export type ApiSettings = {
  enabled: boolean;
  dailyRequests: number | null;
  dailyTokens: number | null;
  dailyImages: number | null;
  perMinute: number;
  maxOutputTokens: number;
  maxKeys: number;
};

export const API_SETTING_DEFAULTS: ApiSettings = {
  enabled: false,
  dailyRequests: null,
  dailyTokens: null,
  dailyImages: 20,
  perMinute: 30,
  maxOutputTokens: 16384,
  maxKeys: 5,
};

/** The widest an integer column of the database can hold. */
const INT = 2_147_483_647;

function cap(value: unknown, max = Number.MAX_SAFE_INTEGER): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[\s\u00a0_]/g, ""));
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Лимит — целое число или пустое поле");
  if (n > max) throw new Error(`Лимит не больше ${max}`);
  return n;
}

function requiredCap(value: unknown, max: number, fallback: number): number {
  const n = cap(value, max);
  if (n == null || n < 1) return fallback;
  return n;
}

/** Пустое поле суточного лимита значит «без лимита». 0 ключей — тоже без потолка. */
export function settingsInput(input: unknown): ApiSettings {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return {
    enabled: raw.enabled === true,
    dailyRequests: cap(raw.dailyRequests),
    dailyTokens: cap(raw.dailyTokens),
    dailyImages: cap(raw.dailyImages),
    perMinute: requiredCap(raw.perMinute, INT, 30),
    maxOutputTokens: requiredCap(raw.maxOutputTokens, INT, 4096),
    maxKeys: cap(raw.maxKeys, INT) ?? 5,
  };
}
