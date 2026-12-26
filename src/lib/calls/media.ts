import type { IceServer } from "./core";

export type Letter = { type: "offer" | "answer"; sdp: string };
export type Health = { rtt: number | null; loss: number; relayed: boolean };
export type Ears = {
  candidate(item: RTCIceCandidateInit): void;
  state(now: "connected" | "weak" | "failed"): void;
  remote(stream: MediaStream): void;
  /** The own picture stopped by itself: the screen is no longer shared, the camera was pulled out. */
  dark(): void;
  health(now: Health): void;
  /** The net cannot carry the picture now, only the voice. */
  thin(on: boolean): void;
};
/** The sound and the picture of one call: the browser does it, or the Linux program, whose web engine cannot. */
export interface CallMedia {
  /** Whether a lost connection can be made anew without a new call. */
  readonly renewable: boolean;
  open(video: boolean): Promise<void>;
  servers(ice: IceServer[]): void;
  offer(again: boolean): Promise<Letter>;
  answer(offer: Letter): Promise<Letter>;
  accept(answer: Letter): Promise<void>;
  candidate(item: RTCIceCandidateInit): Promise<void>;
  microphone(on: boolean): void;
  camera(on: boolean): Promise<boolean>;
  screen(on: boolean): Promise<boolean>;
  local(): MediaStream | null;
  use?(kind: "audioinput" | "videoinput", id: string): Promise<void>;
  close(): void;
}

const PICKED = "vv.call.devices";
export type Picked = { audioinput?: string; videoinput?: string; audiooutput?: string };
export function pickedDevices(): Picked { try { return JSON.parse(localStorage.getItem(PICKED) || "{}") as Picked; } catch { return {}; } }
export function keepDevice(kind: keyof Picked, id: string) { try { localStorage.setItem(PICKED, JSON.stringify({ ...pickedDevices(), [kind]: id })); } catch { /* private mode */ } }

/** How much the picture may take. A camera must stay smooth, a shared screen must stay readable. */
const CAMERA = { maxBitrate: 1_600_000, maxFramerate: 30 };
const SCREEN = { maxBitrate: 2_500_000, maxFramerate: 15 };
const sound = (id?: string): MediaTrackConstraints => ({ echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(id ? { deviceId: { ideal: id } } : {}) });

export class BrowserMedia implements CallMedia {
  readonly renewable = true;
  private pc: RTCPeerConnection | null = null;
  private ice: IceServer[] = [];
  private early: RTCIceCandidateInit[] = [];
  private audio: MediaStreamTrack | null = null;
  private video: MediaStreamTrack | null = null;
  private showing = false;
  private there = new MediaStream();
  private timer = 0;
  private closed = false;
  private thin = false;
  private poor = 0;
  private fine = 0;
  private last = { lost: 0, got: 0 };

  constructor(private readonly ears: Ears) {}

  /** The microphone first: without it there is no call. A camera that fails only turns the call into a voice one. */
  async open(video: boolean) {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") throw new Error("no-media");
    const lens = video ? this.lens().catch(() => undefined) : null;
    try { this.hear((await navigator.mediaDevices.getUserMedia({ audio: sound(pickedDevices().audioinput) })).getAudioTracks()[0] ?? null); }
    finally { await lens; if (this.closed) this.free(); }
  }
  private hear(track: MediaStreamTrack | null) {
    const on = this.audio?.enabled ?? true;
    this.audio?.stop();
    this.audio = track;
    if (!track) return;
    track.enabled = on;
    track.contentHint = "speech";
    // A headset was pulled out: the call goes on with the microphone that is left.
    track.onended = () => { if (this.audio === track && !this.closed) void this.use("audioinput", "").catch(() => undefined); };
  }
  private async lens(id = pickedDevices().videoinput) {
    const seen = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, ...(id ? { deviceId: { ideal: id } } : { facingMode: "user" }) } });
    this.look(seen.getVideoTracks()[0] ?? null, false);
  }
  private look(track: MediaStreamTrack | null, screen: boolean) {
    this.video?.stop();
    this.video = track;
    this.showing = Boolean(track && screen);
    if (!track) return;
    track.contentHint = screen ? "detail" : "motion";
    track.onended = () => { if (this.video === track && !this.closed) { this.look(null, false); void this.put(); this.ears.dark(); } };
  }
  local() { return this.video ? new MediaStream([this.video]) : null; }
  servers(ice: IceServer[]) { this.ice = ice; }

  private build() {
    if (this.pc) return this.pc;
    // One path for everything, and the addresses are looked for before they are needed.
    const pc = new RTCPeerConnection({ iceServers: this.ice as RTCIceServer[], bundlePolicy: "max-bundle", iceCandidatePoolSize: 1 });
    this.pc = pc;
    pc.onicecandidate = (event) => { if (event.candidate?.candidate) this.ears.candidate(event.candidate.toJSON()); };
    pc.ontrack = (event) => { this.there.addTrack(event.track); this.ears.remote(new MediaStream(this.there.getTracks())); };
    pc.onconnectionstatechange = () => {
      const now = pc.connectionState;
      if (now === "connected") { this.ears.state("connected"); this.measure(); void this.tune(); }
      else if (now === "disconnected") this.ears.state("weak");
      else if (now === "failed") this.ears.state("failed");
    };
    return pc;
  }
  async offer(again: boolean): Promise<Letter> {
    const pc = this.build();
    if (!pc.getTransceivers().length) {
      pc.addTransceiver(this.audio ?? "audio", { direction: "sendrecv" });
      // A picture is always agreed on too, so a camera can be turned on later without a new agreement.
      pc.addTransceiver(this.video ?? "video", { direction: "sendrecv" });
    }
    await pc.setLocalDescription(await pc.createOffer({ iceRestart: again }));
    return { type: "offer", sdp: pc.localDescription!.sdp };
  }
  async answer(offer: Letter): Promise<Letter> {
    const pc = this.build();
    await this.accept(offer);
    for (const line of pc.getTransceivers()) {
      line.direction = "sendrecv";
      await line.sender.replaceTrack(line.receiver.track.kind === "audio" ? this.audio : this.video).catch(() => undefined);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    return { type: "answer", sdp: pc.localDescription!.sdp };
  }
  async accept(letter: Letter) {
    const pc = this.build();
    await pc.setRemoteDescription(letter);
    for (const item of this.early.splice(0)) await pc.addIceCandidate(item).catch(() => undefined);
  }
  async candidate(item: RTCIceCandidateInit) {
    if (this.pc?.remoteDescription) await this.pc.addIceCandidate(item).catch(() => undefined); else this.early.push(item);
  }

  private sender(kind: "audio" | "video") { return this.pc?.getTransceivers().find((line) => line.receiver.track.kind === kind)?.sender; }
  private async put() { await this.sender("video")?.replaceTrack(this.video); await this.tune(); }
  /** The voice goes first, the picture takes what is left. */
  private async tune() {
    const shape = async (kind: "audio" | "video", change: (first: RTCRtpEncodingParameters, all: RTCRtpSendParameters) => void) => {
      const sender = this.sender(kind);
      const now = sender?.getParameters();
      if (!sender || !now?.encodings?.[0]) return;
      change(now.encodings[0], now);
      await sender.setParameters(now).catch(() => undefined);
    };
    await shape("audio", (first) => { first.priority = "high"; first.networkPriority = "high"; });
    await shape("video", (first, all) => {
      Object.assign(first, this.showing ? SCREEN : CAMERA, { active: !this.thin });
      all.degradationPreference = this.showing ? "maintain-resolution" : "balanced";
    });
  }
  private measure() {
    if (this.timer) return;
    this.timer = window.setInterval(() => { void this.check().catch(() => undefined); }, 2_500);
  }
  private async check() {
    if (!this.pc || this.pc.connectionState !== "connected") return;
    let rtt: number | null = null, room: number | null = null, relayed = false, lost = 0, got = 0;
    const all = await this.pc.getStats();
    all.forEach((row: Record<string, unknown>) => {
      if (row.type === "candidate-pair" && row.nominated === true && row.state === "succeeded") {
        if (typeof row.currentRoundTripTime === "number") rtt = Math.round(row.currentRoundTripTime * 1000);
        if (typeof row.availableOutgoingBitrate === "number") room = row.availableOutgoingBitrate;
        const near = all.get(row.localCandidateId as string) as { candidateType?: string } | undefined;
        const far = all.get(row.remoteCandidateId as string) as { candidateType?: string } | undefined;
        relayed = near?.candidateType === "relay" || far?.candidateType === "relay";
      } else if (row.type === "inbound-rtp" && row.kind === "audio") { lost = Number(row.packetsLost) || 0; got = Number(row.packetsReceived) || 0; }
    });
    const missing = Math.max(0, lost - this.last.lost), came = Math.max(0, got - this.last.got);
    this.last = { lost, got };
    this.ears.health({ rtt, loss: missing + came > 20 ? missing / (missing + came) : 0, relayed });
    if (!this.video && !this.thin) return;
    // Below this the picture only spoils the voice. It comes back when there has been enough room for a while.
    if (room !== null && room < 110_000) { this.poor++; this.fine = 0; } else { this.poor = 0; this.fine++; }
    if (!this.thin && this.poor >= 3 || this.thin && this.fine >= 4) { this.thin = !this.thin; this.poor = this.fine = 0; await this.tune(); this.ears.thin(this.thin); }
  }

  microphone(on: boolean) { if (this.audio) this.audio.enabled = on; }
  async camera(on: boolean) {
    if (on) { if (!this.video || this.showing) await this.lens(); } else this.look(null, false);
    if (this.closed) { this.free(); return false; }
    await this.put();
    return Boolean(this.video);
  }
  async screen(on: boolean) {
    if (on) this.look((await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } } })).getVideoTracks()[0] ?? null, true); else this.look(null, false);
    if (this.closed) { this.free(); return false; }
    await this.put();
    return Boolean(this.video);
  }
  async use(kind: "audioinput" | "videoinput", id: string) {
    if (kind === "videoinput") { if (this.video && !this.showing) { await this.lens(id); await this.put(); } return; }
    const next = await navigator.mediaDevices.getUserMedia({ audio: sound(id) });
    this.hear(next.getAudioTracks()[0] ?? null);
    if (this.closed) { this.free(); return; }
    await this.sender("audio")?.replaceTrack(this.audio);
  }
  private free() { this.audio?.stop(); this.video?.stop(); this.audio = this.video = null; }
  close() { this.closed = true; window.clearInterval(this.timer); this.pc?.close(); this.free(); }
}
