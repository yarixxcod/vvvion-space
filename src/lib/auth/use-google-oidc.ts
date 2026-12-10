import { useEffect, useState } from "react";
import { GOOGLE_AUTH_PATH } from "./google-oidc-policy";
import { MAIN_ORIGIN } from "../site-hosts";

export type GoogleStatus = { available: boolean; pending?: boolean; sent?: boolean };

export function useGoogleEntry() {
  const [status, setStatus] = useState<GoogleStatus>({ available: false });
  useEffect(() => {
    if (window.location.origin !== MAIN_ORIGIN) return;
    const controller = new AbortController();
    void fetch(GOOGLE_AUTH_PATH + "/status", {
      credentials: "same-origin", cache: "no-store", signal: controller.signal,
    }).then((r) => r.ok ? r.json() as Promise<GoogleStatus> : null).then((value) => {
      if (value?.available === true && !controller.signal.aborted) setStatus(value);
    }).catch(() => { /* Email login stays available. */ });
    return () => controller.abort();
  }, []);
  return status;
}
