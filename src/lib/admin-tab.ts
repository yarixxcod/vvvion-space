const ADMIN_TABS = ["people", "legal", "agent", "prompt", "telegram", "models", "images", "service", "desk", "stats", "servers", "release", "prices", "api", "backup"] as const;
export type AdminTabId = (typeof ADMIN_TABS)[number];

export function adminTab(value: unknown): AdminTabId | undefined {
  return ADMIN_TABS.find((item) => item === value);
}
