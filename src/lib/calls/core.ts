/** Rules of a call that need neither a database nor a browser. */
export type CallState = "ringing" | "active" | "ended";
export type CallReason = "done" | "declined" | "missed" | "busy" | "lost" | "elsewhere";
export type CallPeer = { id: string; name: string; image: string | null };
export type CallView = {
  id: string; roomId: string; video: boolean; state: CallState; reason: CallReason | null;
  /** This account started the call. */ mine: boolean; peer: CallPeer; at: string; answeredAt: string | null;
};
export type SignalKind = "offer" | "answer" | "ice" | "media" | "proof";
export type CallSignal = { id: number; kind: SignalKind; payload: Record<string, unknown> };
export type IceServer = { urls: string[]; username?: string; credential?: string };

/** How long a phone rings, and how long a silent side is waited for. */
export const RING_SECONDS = 45;
export const LOST_SECONDS = 40;

export const STUN: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

export function asDevice(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(value)) throw new Error("Устройство не опознано");
  return value;
}

/** A number for the pictures of a call, see proof.ts. */
const isWord = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
/** Only what a connection needs: a description, candidates in a row, or "my camera is off". */
export function asSignals(value: unknown): { kind: SignalKind; payload: Record<string, unknown> }[] {
  if (!Array.isArray(value) || !value.length || value.length > 40) throw new Error("Пустой сигнал звонка");
  return value.map((item) => {
    const row = item && typeof item === "object" ? item as { kind?: unknown; payload?: unknown } : {};
    const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? row.payload as Record<string, unknown> : null;
    if (!payload) throw new Error("Сигнал звонка не читается");
    if (row.kind === "offer" || row.kind === "answer") {
      if (typeof payload.sdp !== "string" || !payload.sdp.startsWith("v=0") || payload.sdp.length > 28_000) throw new Error("Сигнал звонка не читается");
      const word = row.kind === "offer" ? "commit" : "nonce";
      return { kind: row.kind, payload: { type: row.kind, sdp: payload.sdp, ...(isWord(payload[word]) ? { [word]: payload[word] } : {}) } };
    }
    if (row.kind === "ice") {
      if (typeof payload.candidate !== "string" || payload.candidate.length > 600) throw new Error("Сигнал звонка не читается");
      return { kind: "ice", payload: {
        candidate: payload.candidate, sdpMid: typeof payload.sdpMid === "string" ? payload.sdpMid.slice(0, 40) : null,
        sdpMLineIndex: Number.isInteger(payload.sdpMLineIndex) ? payload.sdpMLineIndex : null,
      } };
    }
    if (row.kind === "proof") { if (!isWord(payload.nonce)) throw new Error("Сигнал звонка не читается"); return { kind: "proof", payload: { nonce: payload.nonce } }; }
    if (row.kind === "media") return { kind: "media", payload: { camera: payload.camera === true, microphone: payload.microphone !== false } };
    throw new Error("Сигнал звонка не читается");
  });
}

/** What a call leaves in the chat. */
export function callNote(video: boolean, reason: CallReason, seconds: number): string {
  const what = video ? "Видеозвонок" : "Звонок";
  const icon = video ? "📹" : "📞";
  if (reason === "missed") return `${icon} Пропущенный ${what.toLowerCase()}`;
  if (reason === "declined") return `${icon} ${what} отклонён`;
  if (reason === "busy") return `${icon} ${what}: абонент занят`;
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const rest = `${String(Math.floor(whole / 60) % 60).padStart(hours ? 2 : 1, "0")}:${String(whole % 60).padStart(2, "0")}`;
  return `${icon} ${what}, ${hours ? `${hours}:` : ""}${rest}`;
}

export type RelayInput = { kind: "cloudflare" | "turn"; address: string; secret: string };
export function asRelay(input: unknown): RelayInput {
  const raw = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const address = typeof raw.address === "string" ? raw.address.trim() : "";
  const secret = typeof raw.secret === "string" ? raw.secret.trim() : "";
  if (raw.kind === "cloudflare") {
    if (!/^[A-Za-z0-9]{16,80}$/.test(address)) throw new Error("ID ключа TURN: буквы и цифры из кабинета Cloudflare");
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(secret)) throw new Error("Токен Cloudflare выглядит не так");
    return { kind: "cloudflare", address, secret };
  }
  if (raw.kind === "turn") {
    const host = address.replace(/^turns?:/i, "");
    if (!/^[A-Za-z0-9.-]{3,200}(?::\d{2,5})?$/.test(host)) throw new Error("Адрес сервера: например turn.example.com:3478");
    if (secret.length < 16 || secret.length > 200 || /\s/.test(secret)) throw new Error("Секрет сервера: от 16 символов без пробелов");
    return { kind: "turn", address: /:\d+$/.test(host) ? host : `${host}:3478`, secret };
  }
  throw new Error("Выберите сервер для звонков");
}
