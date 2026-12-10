import { mirrorContext } from "../../src/lib/mirror-identity.server.ts";
import { metricaFrame } from "../../src/lib/yandex-metrica-frame.server.ts";
import { METRICA_FRAME_PATH } from "../../src/lib/yandex-metrica.ts";

export default function yandexMetrica(event: { url: URL; req: Request }, next: () => unknown) {
  if (event.url.pathname !== METRICA_FRAME_PATH) return next();
  return metricaFrame(event, process.env.YANDEX_METRICA_COUNTER_ID, Boolean(mirrorContext.getStore()));
}
