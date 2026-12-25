/** Product token the desktop client (Windows and Linux) appends to the user agent. Version changes per release. */
export const DESKTOP_UA_SOURCE = "(?:^|\\s)VVVionDesktop\\/[0-9][^\\s]*(?=\\s|$)";

const DESKTOP_UA = new RegExp(DESKTOP_UA_SOURCE, "u");
const ANDROID_UA = /(?:^|\s)vvvionApp\/[^\s]*/u;

export function desktopUserAgent(ua: string): boolean {
  return DESKTOP_UA.test(ua);
}

export function androidUserAgent(ua: string): boolean {
  return ANDROID_UA.test(ua);
}

/** Layout-only. Does not grant auth or permissions. Android keeps the phone layout. */
export function windowsShellFrom(ua: string, bridge?: { isDesktop?: boolean; platform?: string } | null): boolean {
  if (androidUserAgent(ua)) return false;
  if (desktopUserAgent(ua)) return true;
  return bridge?.isDesktop === true && (bridge.platform === "windows" || bridge.platform === "linux");
}

/** The version of the Android app from the browser name: "... VVVionAndroid/4.0.5 ...". */
export function appVersionAtLeast(major: number, minor: number, patch: number, agent = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  const found = /(?:^|\s)VVVionAndroid\/(\d+)\.(\d+)(?:\.(\d+))?/.exec(agent);
  if (!found) return false;
  const have = [Number(found[1]), Number(found[2]), Number(found[3] ?? 0)];
  const need = [major, minor, patch];
  const at = have.findIndex((part, i) => part !== need[i]);
  return at < 0 || have[at]! > need[at]!;
}
