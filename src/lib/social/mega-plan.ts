export const MEGA_PRICE = 1500;
export const MEGA_DAYS = 30;
export const MEGA_QUOTA = 2 * 1024 * 1024 * 1024;
export const MEGA_CHUNK = 1536 * 1024;
/** The largest piece one request may carry; on the way to the disk it is cut into chunks. */
export const MEGA_PIECE = 16 * 1024 * 1024;
export const DEFAULT_AGENT_PORT = 8742;

export function agentPortOk(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 443 && port !== 8443;
}

export function sshPortOk(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535 && port !== 443 && port !== 8443;
}

export function diskNameOk(value: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(value);
}

export function hostOk(value: string): boolean {
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) {
    return /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(value) && !value.includes("..");
  }
  return value.split(".").every((part) => Number(part) <= 255);
}

export function sshUserOk(value: string): boolean {
  return /^[a-z_][a-z0-9_-]{0,31}$/.test(value);
}

export function entryName(value: string): string {
  const name = value.replace(/[^\p{L}\p{N}._ ()-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name || name === "." || name === "..") throw new Error("Так не назвать");
  return name;
}

/** A free name in the same folder: `photo (1).png`, then `photo (2).png`. */
export function siblingName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 8 && !name.slice(dot).includes(" ") ? name.slice(dot) : "";
  const stem = (ext ? name.slice(0, name.length - ext.length) : name).trim() || "Файл";
  for (let n = 1; n < 100; n += 1) {
    const next = `${stem} (${n})${ext}`.slice(0, 80);
    if (!taken.has(next)) return next;
  }
  return `${stem} (${nTail()})${ext}`.slice(0, 80);
}

function nTail(): string {
  return Math.random().toString(36).slice(2, 6);
}

export function pickNode(nodes: { id: string; used: number; ready: boolean }[]): string | null {
  const ready = nodes.filter((node) => node.ready);
  ready.sort((a, b) => a.used - b.used || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ready[0]?.id ?? null;
}

export function siteOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Адрес сайта не подходит");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Адрес сайта не подходит");
  if (url.username || url.password) throw new Error("Адрес сайта не подходит");
  return url.origin;
}

