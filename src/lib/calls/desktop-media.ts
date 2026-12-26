import type { IceServer } from "./core";
import type { CallMedia, Ears, Letter } from "./media";

type Said = { type: "ready" | "offer" | "answer" | "ice" | "state" | "camera" | "error"; sdp?: string; candidate?: string; index?: number; state?: string; on?: boolean; text?: string };

/**
 * The Linux program keeps the sound and the picture itself (native/call in its repository): its web engine has no WebRTC.
 * The page only passes the letters of the call, and the picture of the other side opens in a window of the system.
 */
export class DesktopMedia implements CallMedia {
  readonly renewable = false;
  private waiting = new Map<string, { go: (said: Said) => void; fail: (error: Error) => void }>();
  private closed = false;
  private readonly on = (event: Event) => this.hear((event as CustomEvent<Said>).detail);
  constructor(private readonly ears: Ears) { window.addEventListener("vv-peer", this.on); }

  private tell(op: Record<string, unknown>) { return window.VvvionDesktop?.peer?.(op) ?? Promise.resolve(false); }
  private ask(op: Record<string, unknown>, answer: Said["type"]): Promise<Said> {
    return new Promise<Said>((go, stop) => {
      const timer = window.setTimeout(() => fail(new Error("no-media")), 15_000);
      const end = () => { window.clearTimeout(timer); this.waiting.delete(answer); };
      const fail = (error: Error) => { end(); stop(error); };
      this.waiting.set(answer, { go: (said) => { end(); go(said); }, fail });
      void this.tell(op).then((taken) => { if (!taken) fail(new Error("no-media")); });
    });
  }
  private hear(said: Said) {
    if (this.closed || !said) return;
    if (said.type === "error") { for (const item of [...this.waiting.values()]) item.fail(new Error(said.text || "no-media")); if (!this.waiting.size) this.ears.state("failed"); return; }
    const waiting = this.waiting.get(said.type);
    if (waiting) { waiting.go(said); return; }
    if (said.type === "ice" && said.candidate) this.ears.candidate({ candidate: said.candidate, sdpMid: null, sdpMLineIndex: said.index ?? 0 });
    else if (said.type === "state") { if (said.state === "connected") this.ears.state("connected"); else if (said.state === "disconnected") this.ears.state("weak"); else if (said.state === "failed") this.ears.state("failed"); }
    else if (said.type === "camera" && said.on === false) this.ears.dark();
  }
  async open(video: boolean) { await this.ask({ op: "open", video }, "ready"); }
  servers(ice: IceServer[]) { void this.tell({ op: "servers", ice }); }
  async offer(): Promise<Letter> { return { type: "offer", sdp: (await this.ask({ op: "offer" }, "offer")).sdp ?? "" }; }
  async answer(offer: Letter): Promise<Letter> { return { type: "answer", sdp: (await this.ask({ op: "remote", type: "offer", sdp: offer.sdp }, "answer")).sdp ?? "" }; }
  async accept(answer: Letter) { await this.tell({ op: "remote", type: answer.type, sdp: answer.sdp }); }
  async candidate(item: RTCIceCandidateInit) { if (item.candidate) await this.tell({ op: "ice", candidate: item.candidate, index: item.sdpMLineIndex ?? 0 }); }
  microphone(on: boolean) { void this.tell({ op: "microphone", on }); }
  async camera(on: boolean) { return (await this.ask({ op: "camera", on }, "camera")).on === true; }
  async screen(on: boolean) { return (await this.ask({ op: "screen", on }, "camera")).on === true; }
  local() { return null; }
  close() { if (this.closed) return; this.closed = true; window.removeEventListener("vv-peer", this.on); for (const item of [...this.waiting.values()]) item.fail(new Error("closed")); void this.tell({ op: "close" }); }
}
