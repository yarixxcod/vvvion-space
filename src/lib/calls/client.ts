import { desktopHas, desktopSystem } from "@/lib/app-bridge";
import { getBearerToken } from "@/lib/auth/client";
import { txNow } from "@/lib/lang";
import type { CallSignal, CallView, IceServer, SignalKind } from "./core";
import { DesktopMedia } from "./desktop-media";
import { CallProof, type ProofLetter, type ProofSign } from "./proof";
import { BrowserMedia, type CallMedia, type Ears, type Health, type Letter } from "./media";

/** What the call looks like at this moment. One call at a time. */
export type CallLook = {
  call: CallView;
  phase: "incoming" | "dialing" | "connecting" | "talking" | "weak" | "over";
  microphone: boolean; camera: boolean; screen: boolean;
  peerMicrophone: boolean; peerCamera: boolean;
  local: MediaStream | null; remote: MediaStream | null;
  since: number | null; problem: string;
  health: Health | null;
  /** What both sides compare aloud. */ signs: readonly ProofSign[] | null;
};

let look: CallLook | null = null;
const listeners = new Set<() => void>();
export const watchCall = (go: () => void) => { listeners.add(go); return () => { listeners.delete(go); }; };
export const callNow = () => look;
function show(next: CallLook | null) { look = next; for (const go of listeners) go(); }
const patch = (change: Partial<CallLook>) => { if (look) show({ ...look, ...change }); };

/** The Linux program has an engine of its own, everywhere else the browser does the work. */
export const canCall = () => desktopHas("peer") || typeof RTCPeerConnection !== "undefined";

const device = (() => { try { return crypto.randomUUID(); } catch { return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`; } })();

export class CallError extends Error { constructor(readonly status: number, message: string) { super(message); } }
type Answer = { call: CallView; ice?: IceServer[]; signals: CallSignal[] };
async function api<T>(query: string, body?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const headers = new Headers({ "x-vvvion-app": "1" });
  const token = getBearerToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (body) { headers.set("content-type", "application/json"); headers.set("idempotency-key", crypto.randomUUID()); }
  const answer = await fetch(`/api/mobile/v1/calls${query}`, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify({ ...body, device }) : undefined, signal, cache: "no-store", keepalive: body?.action === "end" });
  const data = await answer.json().catch(() => ({})) as T & { message?: string };
  if (!answer.ok) throw new CallError(answer.status, data.message || txNow({ ru: "Сервер не ответил", en: "The server did not answer", kk: "Сервер жауап бермеді" }));
  return data;
}

const netKind = () => (typeof navigator === "undefined" ? "" : (navigator as { connection?: { type?: string } }).connection?.type ?? "");

/** One call from the first ring to the last word. */
class Line {
  private since = 0;
  private stop = new AbortController();
  private queue: { kind: SignalKind; payload: unknown }[] = [];
  private flushing = 0;
  private turn: Promise<void> = Promise.resolve();
  private offered = false;
  private patience = 0;
  private restarts = 0;
  private way = netKind();
  /** From Wi-Fi to mobile and back. The same event also comes with every new estimate of the speed, which changes nothing here. */
  private readonly net = () => { const now = netKind(); if (now !== this.way && callNow()?.since) this.again(400); this.way = now; };
  private readonly back = () => { if (callNow()?.since) this.again(400); };
  private readonly proof = new CallProof((signs) => { if (!this.over) patch({ signs }); });
  over = false;

  constructor(public id: string, public mine: boolean, readonly media: CallMedia) {
    window.addEventListener("online", this.back);
    (navigator as { connection?: EventTarget }).connection?.addEventListener?.("change", this.net);
  }
  static open(id: string, mine: boolean): Line {
    let self: Line | null = null;
    const ears: Ears = {
      candidate: (item) => self?.send("ice", item),
      state: (now) => self?.changed(now),
      remote: (stream) => patch({ remote: stream }),
      dark: () => { patch({ camera: false, screen: false, local: null }); self?.tell(); },
      health: (health) => patch({ health }),
      thin: (on) => patch({ problem: on ? txNow({ ru: "Слабая сеть: видео на паузе, голос остаётся", en: "Weak network: the picture is paused, the voice stays", kk: "Желі әлсіз: бейне тоқтады, дауыс қалды" }) : "" }),
    };
    self = new Line(id, mine, desktopHas("peer") ? new DesktopMedia(ears) : new BrowserMedia(ears));
    return self;
  }

  begin(ice: IceServer[]) {
    this.media.servers(ice);
    // The caller writes the offer while it still rings, so after the answer there is nothing left to wait for.
    if (this.mine) this.turn = this.turn.then(() => this.offer(false)).catch(() => undefined);
    void this.follow();
  }
  private changed(now: "connected" | "weak" | "failed") {
    if (this.over) return;
    if (now === "connected") {
      window.clearTimeout(this.patience); this.patience = 0; this.restarts = 0;
      patch({ phase: "talking", since: callNow()?.since ?? Date.now(), problem: "" });
    } else if (now === "weak") { patch({ phase: "weak", problem: "" }); this.again(2_500); }
    else if (this.mine && !this.media.renewable) { void api("", { action: "end", id: this.id }).catch(() => undefined); this.finish("lost"); }
    else { patch({ phase: "weak", problem: txNow({ ru: "Связь прервалась, соединяю заново", en: "The connection dropped, reconnecting", kk: "Байланыс үзілді, қайта қосылуда" }) }); this.again(0); }
  }
  /** Another way to the other side: the net has changed or the old way is silent. Only the caller proposes it, so the two never argue. */
  private again(after: number) {
    if (!this.mine || this.over || !this.media.renewable) return;
    window.clearTimeout(this.patience);
    this.patience = window.setTimeout(() => {
      this.patience = 0;
      if (this.over || ++this.restarts > 8) return;
      this.turn = this.turn.then(() => this.offer(true)).catch(() => undefined);
      this.again(6_000 + 2_000 * this.restarts);
    }, after);
  }
  private async offer(again: boolean) {
    if (this.over) return;
    const letter = await this.media.offer(again);
    this.offered = true;
    this.send("offer", { ...letter, ...await this.proof.write("offer", letter.sdp) });
    if (!again) this.tell();
  }
  private async take(signal: CallSignal) {
    if (this.over) return;
    if (signal.kind === "media") { patch({ peerCamera: signal.payload.camera === true, peerMicrophone: signal.payload.microphone !== false }); return; }
    if (signal.kind === "ice") { await this.media.candidate(signal.payload as RTCIceCandidateInit); return; }
    if (signal.kind === "proof") { await this.proof.open(signal.payload.nonce); return; }
    const letter = signal.payload as unknown as Letter;
    if (signal.kind === "answer") {
      await this.media.accept({ type: "answer", sdp: letter.sdp });
      const nonce = await this.proof.read("answer", signal.payload as ProofLetter);
      if (nonce) this.send("proof", { nonce });
      return;
    }
    if (signal.kind !== "offer") return;
    const own = await this.media.answer({ type: "offer", sdp: letter.sdp });
    await this.proof.read("offer", signal.payload as ProofLetter);
    this.send("answer", { ...own, ...await this.proof.write("answer", own.sdp) });
    this.tell();
  }
  tell() { const now = callNow(); this.send("media", { camera: Boolean(now?.camera || now?.screen), microphone: now?.microphone !== false }); }

  /** Candidates come in a crowd: they travel together. The first ones go at once, they are what the connection waits for. */
  send(kind: SignalKind, payload: unknown) {
    this.queue.push({ kind, payload });
    if (!this.flushing) this.flushing = window.setTimeout(() => void this.flush(), kind === "ice" ? 60 : 0);
  }
  private async flush(attempt = 0): Promise<void> {
    const items = this.queue.splice(0, 30);
    if (!items.length || this.over) { this.flushing = 0; return; }
    try { await api("", { action: "signal", id: this.id, items }); }
    catch (error) {
      if (this.over || error instanceof CallError && error.status < 500 && error.status !== 429 || attempt > 5) { this.flushing = 0; return; }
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
    if (this.mine) this.turn = this.turn.then(() => this.offered ? undefined : this.offer(false)).catch(() => undefined);
    return true;
  }

  microphone(on: boolean) { this.media.microphone(on); patch({ microphone: on }); this.tell(); }
  async camera(on: boolean) {
    const shown = await this.media.camera(on);
    if (this.over) return;
    patch({ camera: shown, screen: false, local: this.media.local() });
    this.tell();
  }
  async screen(on: boolean) {
    const shown = await this.media.screen(on);
    if (this.over) return;
    patch({ camera: false, screen: shown, local: this.media.local() });
    this.tell();
  }

  finish(reason: NonNullable<CallView["reason"]>) {
    if (this.over) return;
    this.over = true;
    this.stop.abort();
    window.clearTimeout(this.flushing);
    window.clearTimeout(this.patience);
    window.removeEventListener("online", this.back);
    (navigator as { connection?: EventTarget }).connection?.removeEventListener?.("change", this.net);
    this.media.close();
    if (line === this) line = null;
    const now = callNow();
    if (!now) return;
    show({ ...now, phase: "over", local: null, remote: null, call: { ...now.call, state: "ended", reason: now.call.reason ?? reason } });
    window.setTimeout(() => { if (callNow()?.phase === "over") show(null); }, reason === "elsewhere" ? 900 : 2_600);
  }
  hangUp() { if (this.id) void api("", { action: "end", id: this.id }).catch(() => undefined); this.finish("done"); }
}

let line: Line | null = null;
const fresh = (call: CallView, phase: CallLook["phase"], video: boolean): CallLook => ({ call, phase, microphone: true, camera: video, screen: false, peerMicrophone: true, peerCamera: call.video, local: null, remote: null, since: null, problem: "", signs: null, health: null });
const why = (error: unknown) => error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")
  ? txNow({ ru: "Разрешите доступ к микрофону в настройках браузера", en: "Allow the microphone in the browser settings", kk: "Браузер баптауларында микрофонға рұқсат беріңіз" })
  : error instanceof DOMException && error.name === "NotFoundError" ? txNow({ ru: "Микрофон не найден", en: "No microphone found", kk: "Микрофон табылмады" })
  : error instanceof Error && error.message === "no-media" ? txNow({ ru: "Микрофон недоступен", en: "The microphone is unavailable", kk: "Микрофон қолжетімсіз" })
  : error instanceof Error && error.message ? error.message : txNow({ ru: "Звонок не начался", en: "The call did not start", kk: "Қоңырау басталмады" });

export async function dial(room: { id: string; peerId: string; title: string; image: string | null }, video: boolean): Promise<void> {
  if (look && look.phase !== "over") return;
  if (!canCall()) throw new Error(desktopSystem() === "linux"
    ? txNow({ ru: "Звонки в программе для Linux есть с версии 0.7.0. Обновите её", en: "Calls in the Linux program work since version 0.7.0. Please update it", kk: "Linux бағдарламасында қоңырау 0.7.0 нұсқасынан бастап бар. Оны жаңартыңыз" })
    : txNow({ ru: "Этот браузер не умеет звонить", en: "This browser cannot make calls", kk: "Бұл браузер қоңырау шала алмайды" }));
  const mine = Line.open("", true);
  line = mine;
  const at = new Date().toISOString();
  show(fresh({ id: "", roomId: room.id, video, state: "ringing", reason: null, mine: true, peer: { id: room.peerId, name: room.title, image: room.image }, at, answeredAt: null }, "dialing", video));
  try {
    await mine.media.open(video);
    if (mine.over) return;
    patch({ local: mine.media.local(), camera: video && (desktopHas("peer") || Boolean(mine.media.local())) });
    const answer = await api<Answer>("", { action: "start", roomId: room.id, video });
    mine.id = answer.call.id;
    if (mine.over) { void api("", { action: "end", id: mine.id }).catch(() => undefined); return; }
    patch({ call: answer.call });
    if (answer.call.state === "ended") { mine.finish(answer.call.reason ?? "busy"); return; }
    if (!answer.call.mine) { // both dialled at once: this side answers
      mine.mine = false;
      mine.begin(answer.ice ?? []);
      return;
    }
    mine.begin(answer.ice ?? []);
  } catch (error) { mine.finish("done"); show(null); throw new Error(why(error)); }
}
const allowed = async () => {
  if (desktopHas("peer")) return true;
  try { return (await navigator.permissions.query({ name: "microphone" as PermissionName })).state === "granted"; } catch { return false; }
};
export async function accept(video: boolean): Promise<void> {
  const now = look;
  if (!now || now.phase !== "incoming") return;
  const mine = Line.open(now.call.id, false);
  line = mine;
  patch({ phase: "connecting", camera: video });
  try {
    // A microphone that is already allowed opens while the server is told: neither waits for the other.
    const opened = mine.media.open(video);
    opened.catch(() => undefined);
    if (!await allowed()) await opened;
    if (mine.over) return;
    const answer = await api<Answer>("", { action: "answer", id: now.call.id });
    await opened;
    if (mine.over) return;
    patch({ call: answer.call, local: mine.media.local(), camera: video && (desktopHas("peer") || Boolean(mine.media.local())) });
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

export const switchDevice = async (kind: "audioinput" | "videoinput", id: string) => {
  try { await line?.media.use?.(kind, id); if (kind === "videoinput") patch({ local: line?.media.local() ?? null }); }
  catch (error) { throw new Error(why(error)); }
};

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
