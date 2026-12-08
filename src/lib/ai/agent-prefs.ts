import { diskAccessEnabled } from "@/lib/ai/disk-access";

export type AgentPrefs = {
  autonomy: "auto" | "ask";
  web: boolean;
  image: boolean;
  files: boolean;
  fallback: boolean;
};

const KEY = "vv-agent-v1";

export function readAgentPrefs(): AgentPrefs {
  const files = diskAccessEnabled();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { autonomy: "auto", web: true, image: true, files, fallback: true };
    const parsed = JSON.parse(raw) as Partial<AgentPrefs>;
    return {
      autonomy: parsed.autonomy === "ask" ? "ask" : "auto",
      web: parsed.web !== false,
      image: parsed.image !== false,
      files: typeof parsed.files === "boolean" ? parsed.files : files,
      fallback: parsed.fallback !== false,
    };
  } catch {
    return { autonomy: "auto", web: true, image: true, files, fallback: true };
  }
}

export function writeAgentPrefs(next: AgentPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* Private browser storage may be unavailable. */
  }
}
