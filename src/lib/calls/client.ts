import { getBearerToken } from "@/lib/auth/client";
import { txNow } from "@/lib/lang";
import type { CallSignal, CallView, IceServer, SignalKind } from "./core";

/** What the call looks like at this moment. One call at a time. */
export type CallLook = {
  call: CallView;
  phase: "incoming" | "dialing" | "connecting" | "talking" | "weak" | "over";
  microphone: boolean; camera: boolean; screen: boolean;
  peerMicrophone: boolean; peerCamera: boolean;
  local: MediaStream | null; remote: MediaStream | null;
  since: number | null; problem: string;
};

let look: CallLook | null = null;
const listeners = new Set<() => void>();
export const watchCall = (go: () => void) => { listeners.add(go); return () => { listeners.delete(go); }; };
export const callNow = () => look;
function show(next: CallLook | null) { look = next; for (const go of listeners) go(); }
const patch = (change: Partial<CallLook>) => { if (look) show({ ...look, ...change }); };

const device = (() => { try { return crypto.randomUUID(); } catch { return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`; } })();

export class CallError extends Error { constructor(readonly status: number, message: string) { super(message); } }
type Answer = { call: CallView; ice?: IceServer[]; signals: CallSignal[] };
async function api<T>(query: string, body?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const headers = new Headers({ "x-vvvion-app": "1" });
  const token = getBearerToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (body) { headers.set("content-type", "application/json"); headers.set("idempotency-key", crypto.randomUUID()); }
  const answer = await fetch(`/api/mobile/v1/calls${query}`, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify({ ...body, device }) : undefined, signal, cache: "no-store" });
  const data = await answer.json().catch(() => ({})) as T & { message?: string };
  if (!answer.ok) throw new CallError(answer.status, data.message || txNow({ ru: "Сервер не ответил", en: "The server did not answer", kk: "Сервер жауап бермеді" }));
  return data;
}

/** One call from the first ring to the last word. */
class Line {
  private pc: RTCPeerConnection | null = null;
  private since = 0;
  private stop = new AbortController();
  private queue: { kind: SignalKind; payload: unknown }[] = [];
  private flushing = 0;
  private early: RTCIceCandidateInit[] = [];
  private audio: MediaStreamTrack | null = null;
  private video: MediaStreamTrack | null = null;
  private remote = new MediaStream();
  private ice: IceServer[] = [];
  private turn: Promise<void> = Promise.resolve();
  over = false;

  constructor(public id: string, private readonly mine: boolean) {}

  /** The microphone first: without it there is no call. A camera that fails only turns the call into a voice one. */
  async media(video: boolean) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(txNow({ ru: "Микрофон недоступен в этом браузере", en: "The microphone is unavailable in this browser", kk: "Бұл браузерде микрофон қолжетімсіз" }));
    const sound = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.audio = sound.getAudioTracks()[0] ?? null;
    if (video) await this.lens().catch(() => undefined);
    if (this.over) this.free();
  }
  private async lens() {
    const seen = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } });
    this.video = seen.getVideoTracks()[0] ?? null;
  }
  preview() { return this.video ? new MediaStream([this.video]) : null; }

  begin(ice: IceServer[]) { this.ice = ice; void this.follow(); }

  private build() {
    if (this.pc) return this.pc;
    const pc = new RTCPeerConnection({ iceServers: this.ice as RTCIceServer[] });
    this.pc = pc;
    pc.onicecandidate = (event) => { if (event.candidate?.candidate) this.send("ice", event.candidate.toJSON()); };
    pc.ontrack = (event) => { this.remote.addTrack(event.track); patch({ remote: new MediaStream(this.remote.getTracks()) }); };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "connected") patch({ phase: "talking", since: callNow()?.since ?? Date.now(), problem: "" });
      else if (state === "disconnected") patch({ phase: "weak" });
      else if (state === "failed") { patch({ phase: "weak", problem: txNow({ ru: "Связь прервалась, соединяю заново", en: "The connection dropped, reconnecting", kk: "Байланыс үзілді, қайта қосылуда" }) }); if (this.mine) void this.offer(true); }
    };
    return pc;
  }
  private async offer(again = false) {
    const pc = this.build();
    if (!again) {
      pc.addTransceiver(this.audio ?? "audio", { direction: "sendrecv" });
      pc.addTransceiver(this.video ?? "video", { direction: "sendrecv" });
    }
    await pc.setLocalDescription(await pc.createOffer({ iceRestart: again }));
    this.send("offer", { type: "offer", sdp: pc.localDescription!.sdp });
    this.tell();
  }
  private async take(signal: CallSignal) {
    if (this.over) return;
    if (signal.kind === "media") { patch({ peerCamera: signal.payload.camera === true, peerMicrophone: signal.payload.microphone !== false }); return; }
    const pc = this.build();
    if (signal.kind === "ice") {
      if (pc.remoteDescription) await pc.addIceCandidate(signal.payload as RTCIceCandidateInit).catch(() => undefined); else this.early.push(signal.payload as RTCIceCandidateInit);
      return;
    }
    await pc.setRemoteDescription(signal.payload as unknown as RTCSessionDescriptionInit);
    for (const candidate of this.early.splice(0)) await pc.addIceCandidate(candidate).catch(() => undefined);
    if (signal.kind !== "offer") return;
    // Both sides always agree on a picture too, so a camera can be turned on later without a new agreement.
    for (const line of pc.getTransceivers()) {
      line.direction = "sendrecv";
      await line.sender.replaceTrack(line.receiver.track.kind === "audio" ? this.audio : this.video).catch(() => undefined);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    this.send("answer", { type: "answer", sdp: pc.localDescription!.sdp });
    this.tell();
  }
  private tell() { const now = callNow(); this.send("media", { camera: Boolean(now?.camera || now?.screen), microphone: now?.microphone !== false }); }

  /** Candidates come in a crowd: they travel together. */
  private send(kind: SignalKind, payload: unknown) {
    this.queue.push({ kind, payload });
    if (!this.flushing) this.flushing = window.setTimeout(() => void this.flush(), kind === "ice" ? 180 : 0);
  }
  private async flush(attempt = 0): Promise<void> {
    const items = this.queue.splice(0, 30);
    if (!items.length || this.over) { this.flushing = 0; return; }
    try { await api("", { action: "signal", id: this.id, items }); }
    catch (error) {
      if (this.over || error instanceof CallError && error.status < 500 && error.status !== 429 || attempt > 3) { this.flushing = 0; return; }
      this.queue.unshift(...items);
      await new Promise((go) => setTimeout(go, 400 * (attempt + 1)));
      return this.flush(attempt + 1);
    }
    if (this.queue.length) return this.flush();
    this.flushing = 0;
  }

  private async follow() {
    let state = callNow()?.call.state ?? "ringing";
    let begun = false;
    let misses = 0;
    if (state === "active") begun = this.start();
    while (!this.over) {
      try {
        const answer = await api<Answer>(`?id=${this.id}&device=${device}&since=${this.since}&state=${state}&wait=1`, undefined, this.stop.signal);
        misses = 0;
        if (this.over) return;
        state = answer.call.state;
        patch({ call: answer.call });
        if (state === "ended") { this.finish(answer.call.reason ?? "done"); return; }
        if (state === "active" && !begun) begun = this.start();
        for (const signal of answer.signals) { this.since = Math.max(this.since, signal.id); this.turn = this.turn.then(() => this.take(signal)).catch(() => undefined); }
      } catch (error) {
        if (this.over) return;
        if (error instanceof CallError && error.status < 500 && error.status !== 429 || ++misses > 12) { this.finish("lost"); return; }
        await new Promise((go) => setTimeout(go, Math.min(4_000, 500 * misses)));
      }
    }
  }
  private start() {
    if (callNow()?.phase !== "talking") patch({ phase: "connecting" });
    if (this.mine) this.turn = this.turn.then(() => this.offer()).catch(() => undefined);
    return true;
  }

  microphone(on: boolean) { if (this.audio) this.audio.enabled = on; patch({ microphone: on }); this.tell(); }
  private sender() { return this.pc?.getTransceivers().find((line) => line.receiver.track.kind === "video")?.sender; }
  async camera(on: boolean) {
    if (on && !this.video) await this.lens();
    if (!on && this.video) { this.video.stop(); this.video = null; }
    if (this.over) { this.free(); return; }
    await this.sender()?.replaceTrack(this.video);
    patch({ camera: Boolean(this.video), screen: false, local: this.preview() });
    this.tell();
  }
  async screen(on: boolean) {
    if (!on) return this.camera(false);
    const seen = await navigator.mediaDevices.getDisplayMedia({ video: true });
    this.video?.stop();
    this.video = seen.getVideoTracks()[0] ?? null;
    if (this.video) this.video.onended = () => { void this.camera(false); };
    await this.sender()?.replaceTrack(this.video);
    patch({ camera: false, screen: Boolean(this.video), local: this.preview() });
    this.tell();
  }

  private free() { this.audio?.stop(); this.video?.stop(); this.audio = this.video = null; }
  finish(reason: NonNullable<CallView["reason"]>) {
    if (this.over) return;
    this.over = true;
    this.stop.abort();
    window.clearTimeout(this.flushing);
    this.pc?.close();
    this.free();
    if (line === this) line = null;
    const now = callNow();
    if (!now) return;
    show({ ...now, phase: "over", local: null, remote: null, call: { ...now.call, state: "ended", reason: now.call.reason ?? reason } });
    window.setTimeout(() => { if (callNow()?.phase === "over") show(null); }, reason === "elsewhere" ? 900 : 2_600);
  }
  hangUp() { if (this.id) void api("", { action: "end", id: this.id }).catch(() => undefined); this.finish("done"); }
}

let line: Line | null = null;
const fresh = (call: CallView, phase: CallLook["phase"], video: boolean): CallLook => ({ call, phase, microphone: true, camera: video, screen: false, peerMicrophone: true, peerCamera: call.video, local: null, remote: null, since: null, problem: "" });
const why = (error: unknown) => error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")
  ? txNow({ ru: "Разрешите доступ к микрофону в настройках браузера", en: "Allow the microphone in the browser settings", kk: "Браузер баптауларында микрофонға рұқсат беріңіз" })
  : error instanceof DOMException && error.name === "NotFoundError" ? txNow({ ru: "Микрофон не найден", en: "No microphone found", kk: "Микрофон табылмады" })
  : error instanceof Error && error.message ? error.message : txNow({ ru: "Звонок не начался", en: "The call did not start", kk: "Қоңырау басталмады" });

export async function dial(room: { id: string; peerId: string; title: string; image: string | null }, video: boolean): Promise<void> {
  if (look && look.phase !== "over") return;
  const mine = new Line("", true);
  line = mine;
  const at = new Date().toISOString();
  show(fresh({ id: "", roomId: room.id, video, state: "ringing", reason: null, mine: true, peer: { id: room.peerId, name: room.title, image: room.image }, at, answeredAt: null }, "dialing", video));
  try {
    await mine.media(video);
    if (mine.over) return;
    patch({ local: mine.preview(), camera: Boolean(mine.preview()) });
    const answer = await api<Answer>("", { action: "start", roomId: room.id, video });
    mine.id = answer.call.id;
    if (mine.over) { void api("", { action: "end", id: mine.id }).catch(() => undefined); return; }
    patch({ call: answer.call });
    if (answer.call.state === "ended") { mine.finish(answer.call.reason ?? "busy"); return; }
    if (!answer.call.mine) { // both dialled at once: this side answers
      const theirs = new Line(answer.call.id, false);
      Object.assign(theirs, { audio: mine["audio"], video: mine["video"] });
      line = theirs;
      theirs.begin(answer.ice ?? []);
      return;
    }
    mine.begin(answer.ice ?? []);
  } catch (error) { mine.finish("done"); show(null); throw new Error(why(error)); }
}
export async function accept(video: boolean): Promise<void> {
  const now = look;
  if (!now || now.phase !== "incoming") return;
  const mine = new Line(now.call.id, false);
  line = mine;
  patch({ phase: "connecting", camera: video });
  try {
    await mine.media(video);
    if (mine.over) return;
    patch({ local: mine.preview(), camera: Boolean(mine.preview()) });
    const answer = await api<Answer>("", { action: "answer", id: now.call.id });
    if (mine.over) return;
    patch({ call: answer.call });
    mine.begin(answer.ice ?? []);
  } catch (error) { mine.hangUp(); show(null); throw new Error(why(error)); }
}
export function hangUp() {
  if (line) { line.hangUp(); return; }
  const now = look;
  if (now?.phase !== "incoming") return;
  show(null);
  void api("", { action: "end", id: now.call.id }).catch(() => undefined);
}
export const setMicrophone = (on: boolean) => line?.microphone(on);
export const setCamera = async (on: boolean) => { try { await line?.camera(on); } catch (error) { throw new Error(why(error)); } };
export const setScreen = async (on: boolean) => { try { await line?.screen(on); } catch { /* the person closed the chooser */ } };

/** Listens for calls to this account while the site is open. */
export function listenForCalls(): () => void {
  const stop = new AbortController();
  void (async () => {
    let quick = 0;
    while (!stop.signal.aborted) {
      const known = look?.phase === "incoming" ? look.call.id : "";
      const began = Date.now();
      try {
        const { call } = await api<{ call: CallView | null }>(`?known=${known}&wait=1`, undefined, stop.signal);
        if (stop.signal.aborted) return;
        const open = look;
        if (call && (!open || open.phase === "over")) show(fresh(call, "incoming", call.video));
        else if (!call && open?.phase === "incoming") show(null);
        // While this account already talks, the other call is answered "busy" by the server.
        if (call && open && open.phase !== "over" && open.call.id !== call.id) await new Promise((go) => setTimeout(go, 4_000));
        quick = Date.now() - began < 1_000 && (call?.id ?? "") === known ? quick + 1 : 0;
      } catch (error) {
        if (stop.signal.aborted) return;
        if (error instanceof CallError && (error.status === 401 || error.status === 403 || error.status === 404)) return;
        quick = Math.min(quick + 2, 10);
      }
      if (quick) await new Promise((go) => setTimeout(go, quick * 3_000));
    }
  })();
  return () => { stop.abort(); if (look?.phase === "incoming") show(null); };
}
