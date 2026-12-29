import { hostInList } from "../security/net-host.ts";
import { clipDomains, type ClipHost } from "./grab-url.ts";

/** YouTube keeps its sign-in at Google. */
const MORE: Partial<Record<ClipHost, string[]>> = { youtube: ["google.com"], x: ["twitter.com"], vk: ["vk.com", "vkvideo.ru", "vk.ru", "login.vk.com"] };

/** Only the lines of this network are taken from a file cookies.txt: an exported file often holds every site of the browser. */
export function cookieFile(text: string, site: ClipHost): string {
  const own = [...clipDomains(site), ...(MORE[site] ?? [])], rows: string[] = [];
  for (const raw of text.slice(0, 2_000_000).split(/\r?\n/)) {
    const line = raw.replace(/^#HttpOnly_/, ""), parts = line.split("\t");
    if (parts.length !== 7 || line.startsWith("#") || !hostInList(parts[0]!.replace(/^\./, ""), own)) continue;
    // The rest of Google (mail, disk) is not needed for videos.
    if (site === "youtube" && !/^\.?(?:(?:www|m|accounts)\.)?(?:youtube|google)\.com$/.test(parts[0]!)) continue;
    rows.push(raw.trim() ? raw.replace(/[\r\n]/g, "") : "");
    if (rows.length >= 200) break;
  }
  return rows.length ? `# Netscape HTTP Cookie File\n${rows.join("\n")}\n` : "";
}
