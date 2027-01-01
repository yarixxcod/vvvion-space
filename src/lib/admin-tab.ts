const ADMIN_TABS = ["people", "legal", "agent", "prompt", "telegram", "models", "images", "service", "studio", "inner", "calls", "desk", "watch", "stats", "servers", "vpn", "mega", "music", "release", "prices", "promo", "api", "backup"] as const;
export type AdminTabId = (typeof ADMIN_TABS)[number];

export function adminTab(value: unknown): AdminTabId | undefined {
  return ADMIN_TABS.find((item) => item === value);
}
