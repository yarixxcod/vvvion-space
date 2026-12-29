/** What is worth saying about an outside address before it is opened. Pure: the page and the app follow the same rules. */
export type LinkSign = "plain" | "puny" | "ip" | "port" | "short" | "file" | "deep" | "like";
const SHORT = new Set(["bit.ly", "t.co", "goo.gl", "tinyurl.com", "clck.ru", "is.gd", "cutt.ly", "ow.ly", "rb.gy", "vk.cc", "goo.su", "shorturl.at", "u.to"]);
const RISKY = /\.(?:apk|exe|msi|scr|bat|cmd|ps1|vbs|jar|dmg|pkg|iso|js|reg)$/i;
/** Names people trust, with the hosts that are really theirs. A name inside another host is a common trick. */
const KNOWN: Record<string, RegExp> = {
  sberbank: /(^|\.)sberbank\.(ru|com)$/, gosuslugi: /(^|\.)gosuslugi\.ru$/, kaspi: /(^|\.)kaspi\.kz$/, telegram: /(^|\.)telegram\.(org|me|dog)$/, whatsapp: /(^|\.)whatsapp\.(com|net)$/, steamcommunity: /(^|\.)steamcommunity\.com$/,
  paypal: /(^|\.)paypal\.com$/, google: /(^|\.)google\.[a-z.]{2,6}$|(^|\.)(withgoogle|googleusercontent|googleapis|googleblog)\.com$/, vvvion: /(^|\.)vvvion\.space$/,
};
export function linkSigns(value: string): LinkSign[] {
  let url: URL;
  try { url = new URL(value); } catch { return []; }
  const host = url.hostname.toLowerCase().replace(/^www\./, ""), signs: LinkSign[] = [];
  if (url.protocol === "http:") signs.push("plain");
  if (host.split(".").some((part) => part.startsWith("xn--"))) signs.push("puny");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) signs.push("ip");
  if (url.port) signs.push("port");
  if (SHORT.has(host)) signs.push("short");
  if (RISKY.test(url.pathname)) signs.push("file");
  if (host.split(".").length > 5) signs.push("deep");
  if (Object.entries(KNOWN).some(([name, real]) => host.replace(/[-0]/g, (c) => (c === "0" ? "o" : "")).includes(name) && !real.test(host))) signs.push("like");
  return signs;
}
