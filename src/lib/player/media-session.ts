type Track = { title: string; artist?: string; album?: string; cover?: string | null };

const ready = () => typeof navigator !== "undefined" && "mediaSession" in navigator;
let shown = "";

/** The picture is decoded again on every assignment, so the card is only replaced when it really changed. */
export function syncMediaSession(track: Track | null, playing: boolean, position: number, duration: number, rate = 1) {
  if (!ready()) return;
  const session = navigator.mediaSession;
  if (!track) {
    shown = "";
    session.metadata = null;
    session.playbackState = "none";
    return;
  }
  const cover = track.cover || "";
  const card = [track.title, track.artist, track.album, cover.length, cover.slice(-24)].join("\u0001");
  if (card !== shown) {
    shown = card;
    session.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist || "",
      album: track.album || "",
      artwork: cover ? [{ src: cover, sizes: "512x512", type: /^data:(image\/[a-z+]+)/.exec(cover)?.[1] ?? "image/jpeg" }] : [],
    });
  }
  session.playbackState = playing ? "playing" : "paused";
  try {
    if (duration > 0) session.setPositionState({ duration, position: Math.min(Math.max(0, position), duration), playbackRate: rate });
  } catch { /* some browsers reject a position before playback starts */ }
}

let bound = false;
export function initMediaSessionHandlers(api: { play(): void; pause(): void; next(): void; prev(): void; seek(seconds: number): void; shift(seconds: number): void; stop(): void }) {
  if (bound || !ready()) return;
  bound = true;
  const on = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* this action is not supported here */ }
  };
  on("play", () => api.play());
  on("pause", () => api.pause());
  on("nexttrack", () => api.next());
  on("previoustrack", () => api.prev());
  on("seekto", (detail) => { if (typeof detail.seekTime === "number") api.seek(detail.seekTime); });
  on("seekforward", (detail) => api.shift(detail.seekOffset || 10));
  on("seekbackward", (detail) => api.shift(-(detail.seekOffset || 10)));
  on("stop", () => api.stop());
}
