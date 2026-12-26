import { useEffect, useState } from "react";
import { PhoneCall } from "lucide-react";
import { toast } from "sonner";
import { SecretInput } from "./secret-input";
import { dropCallRelay, getCallRelay, saveCallRelay, tryCallRelay, type RelayState } from "@/lib/calls/relay";

/** Asks the relay for an address the way a call does. Nothing is sent to anyone. */
async function reach(): Promise<boolean> {
  const { ice } = await tryCallRelay();
  const servers = ice.filter((item) => item.username);
  if (!servers.length) return false;
  const pc = new RTCPeerConnection({ iceServers: servers as RTCIceServer[], iceTransportPolicy: "relay" });
  try {
    pc.createDataChannel("check");
    const found = new Promise<boolean>((resolve) => {
      pc.onicecandidate = (event) => { if (event.candidate?.type === "relay" || / typ relay /.test(event.candidate?.candidate ?? "")) resolve(true); else if (!event.candidate) resolve(false); };
      window.setTimeout(() => resolve(false), 9_000);
    });
    await pc.setLocalDescription(await pc.createOffer());
    return await found;
  } finally { pc.close(); }
}

export function CallRelayAdmin() {
  const [state, setState] = useState<RelayState | null>(null);
  const [kind, setKind] = useState<"cloudflare" | "turn">("cloudflare");
  const [address, setAddress] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void getCallRelay().then((now) => { setState(now); if (now.kind) { setKind(now.kind); setAddress(now.address); } }, () => undefined); }, []);
  const run = (work: () => Promise<string>) => { setBusy(true); void work().then((text) => toast.success(text), (error: unknown) => toast.error(error instanceof Error ? error.message : "Не получилось")).finally(() => setBusy(false)); };
  const check = async () => { if (!await reach()) throw new Error("Сервер не выдал адрес. Проверьте данные и открытые порты"); return "Сервер отвечает, звонки пройдут через любую сеть"; };
  return <section className="space-y-3 rounded-3xl border border-line bg-elev p-4">
    <h3 className="flex items-center gap-2 font-medium"><PhoneCall className="size-5 text-accent" aria-hidden />Звонки между людьми</h3>
    <p className="text-sm text-muted">Звонки идут напрямую между устройствами. Если сеть одного из них этого не пускает (часто мобильный интернет), нужен промежуточный сервер. {state?.kind ? `Подключён ${state.kind === "cloudflare" ? "Cloudflare" : state.address}.` : "Сейчас он не подключён, часть звонков не соединится."}</p>
    <div className="flex gap-2" role="group" aria-label="Какой сервер">
      {(["cloudflare", "turn"] as const).map((id) => <button key={id} type="button" aria-pressed={kind === id} className={`press min-h-11 flex-1 rounded-xl border px-3 text-sm ${kind === id ? "border-accent bg-subtle" : "border-line text-muted"}`} onClick={() => { setKind(id); setAddress(state?.kind === id ? state.address : ""); setSecret(""); }}>{id === "cloudflare" ? "Cloudflare" : "Свой coturn"}</button>)}
    </div>
    <p className="text-xs text-muted">{kind === "cloudflare" ? "Кабинет Cloudflare → Realtime → TURN Server → Create. Нужны Turn Token ID и API Token. 1000 ГБ в месяц бесплатно." : "Адрес сервера с портом и секрет static-auth-secret из его настроек."}</p>
    <label className="block text-xs text-faint">{kind === "cloudflare" ? "Turn Token ID" : "Адрес"}<input className="field mt-1" value={address} autoComplete="off" placeholder={kind === "cloudflare" ? "" : "turn.example.com:3478"} onChange={(event) => setAddress(event.target.value)} /></label>
    <label className="block text-xs text-faint">{kind === "cloudflare" ? "API Token" : "Секрет"}<SecretInput value={secret} onChange={setSecret} autoComplete="off" label={kind === "cloudflare" ? "API Token" : "Секрет"} /></label>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy || !address.trim() || !secret.trim()} className="press min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => run(async () => { setState(await saveCallRelay({ data: { kind, address, secret } })); setSecret(""); return check(); })}>Сохранить и проверить</button>
      {state?.kind ? <button type="button" disabled={busy} className="press min-h-11 rounded-xl border border-line px-4 text-sm disabled:opacity-40" onClick={() => run(check)}>Проверить</button> : null}
      {state?.kind ? <button type="button" disabled={busy} className="press min-h-11 rounded-xl border border-line px-4 text-sm text-danger disabled:opacity-40" onClick={() => run(async () => { setState(await dropCallRelay()); setSecret(""); return "Сервер отключён"; })}>Отключить</button> : null}
    </div>
  </section>;
}
