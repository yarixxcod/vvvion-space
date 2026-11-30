const CANONICAL_ORIGIN = "https://vvvion.space";
const SUBSCRIPTION_PATH = /^\/api\/vpn\/[A-Za-z0-9_-]{20,80}$/;

export function nativeVpnImporter(shell: Pick<Window, "location" | "VvvionApp" | "VvvionDesktop">) {
  const { origin } = shell.location;
  const android = shell.VvvionApp;
  if (
    origin === CANONICAL_ORIGIN &&
    typeof android?.vpnImport === "function" &&
    android.vpnAvailable?.() === true
  ) {
    return async (url: string) => {
      if (!validSubscriptionUrl(url) || url.length > 150) return false;
      return (await android.vpnImport!(url)).accepted === true;
    };
  }

  const desktop = shell.VvvionDesktop;
  if (
    (origin === CANONICAL_ORIGIN || origin === "https://www.vvvion.space") &&
    desktop?.isDesktop === true &&
    typeof desktop.importVpn === "function"
  ) {
    return async (url: string) => {
      if (!validSubscriptionUrl(url)) return false;
      return (await desktop.importVpn!(url, "VVVion Connect")) === true;
    };
  }

  return undefined;
}

export function nativeVpnSubscriptionUrl(token: string) {
  return `${CANONICAL_ORIGIN}/api/vpn/${token}`;
}

function validSubscriptionUrl(value: string) {
  return value.startsWith(CANONICAL_ORIGIN) &&
    SUBSCRIPTION_PATH.test(value.slice(CANONICAL_ORIGIN.length));
}
