import "./call-layer.css";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Mic, MicOff, Monitor, Phone, PhoneOff, Settings2, Video, VideoOff } from "lucide-react";
import { toast } from "sonner";
import { PersonFace } from "./person-face";
import { appHas, desktopHas } from "@/lib/app-bridge";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { accept, callNow, canCall, dial, hangUp, listenForCalls, setCamera, setMicrophone, setScreen, switchDevice, watchCall, type CallLook } from "@/lib/calls/client";
import { keepDevice, pickedDevices, type Picked } from "@/lib/calls/media";
import { ring } from "@/lib/calls/ring";
import { useTx } from "@/lib/lang";
import { pauseTrack, readDeck } from "@/lib/player/store";

const none = () => null;
const clock = (from: number, now: number) => { const all = Math.max(0, Math.floor((now - from) / 1000)); const h = Math.floor(all / 3600); return `${h ? `${h}:` : ""}${String(Math.floor(all / 60) % 60).padStart(h ? 2 : 1, "0")}:${String(all % 60).padStart(2, "0")}`; };

function Film({ stream, muted, className, mirror, fit }: { stream: MediaStream | null; muted?: boolean; className: string; mirror?: boolean; fit?: "contain" }) {
  const box = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (box.current && box.current.srcObject !== stream) { box.current.srcObject = stream; void box.current.play().catch(() => undefined); } }, [stream]);
  return <video ref={box} className={className} autoPlay playsInline muted={muted} data-mirror={mirror || undefined} data-fit={fit} />;
}
function Sound({ stream, speaker }: { stream: MediaStream | null; speaker?: string }) {
  const box = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (box.current) { box.current.srcObject = stream; void box.current.play().catch(() => undefined); } }, [stream]);
  useEffect(() => {
    const player = box.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (speaker !== undefined) void player?.setSinkId?.(speaker).catch(() => undefined);
  }, [speaker]);
  return <audio ref={box} autoPlay />;
}

const KINDS = ["audioinput", "audiooutput", "videoinput"] as const;
/** Which microphone, speakers and camera the call uses. The choice is kept for the next calls. */
function Devices({ onSpeaker, onError }: { onSpeaker: (id: string) => void; onError: (work: Promise<void>) => void }) {
  const tx = useTx();
  const [found, setFound] = useState<MediaDeviceInfo[]>([]);
  const [picked, setPicked] = useState<Picked>(pickedDevices);
  useEffect(() => {
    const read = () => void navigator.mediaDevices.enumerateDevices().then((all) => setFound(all.filter((item) => item.deviceId && item.label)), () => undefined);
    read();
    navigator.mediaDevices.addEventListener("devicechange", read);
    return () => navigator.mediaDevices.removeEventListener("devicechange", read);
  }, []);
  const titles = { audioinput: tx({ ru: "Микрофон", en: "Microphone", kk: "Микрофон" }), audiooutput: tx({ ru: "Звук", en: "Sound", kk: "Дыбыс" }), videoinput: tx({ ru: "Камера", en: "Camera", kk: "Камера" }) };
  const pick = (kind: (typeof KINDS)[number], id: string) => {
    keepDevice(kind, id);
    setPicked((now) => ({ ...now, [kind]: id }));
    if (kind === "audiooutput") onSpeaker(id); else onError(switchDevice(kind, id));
  };
  return <div className="cl-devices">{KINDS.map((kind) => {
    const own = found.filter((item) => item.kind === kind);
    return own.length ? <label key={kind}>{titles[kind]}<select value={own.some((item) => item.deviceId === picked[kind]) ? picked[kind] : own[0]!.deviceId} onChange={(event) => pick(kind, event.target.value)}>
      {own.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>)}
    </select></label> : null;
  })}</div>;
}
function Key({ children, label, kind, on, onClick }: { children: ReactNode; label: string; kind?: "end" | "take"; on?: boolean; onClick: () => void }) {
  return <button type="button" className="press cl-key" data-kind={kind} aria-pressed={on} onClick={onClick}><i>{children}</i>{label}</button>;
}

function words(look: CallLook, tx: ReturnType<typeof useTx>, now: number) {
  const { phase, call } = look;
  if (phase === "incoming") return call.video ? tx({ ru: "Входящий видеозвонок", en: "Incoming video call", kk: "Кіріс бейнеқоңырау" }) : tx({ ru: "Входящий звонок", en: "Incoming call", kk: "Кіріс қоңырау" });
  if (phase === "dialing") return call.id ? tx({ ru: "Вызываю", en: "Ringing", kk: "Шақырылуда" }) : tx({ ru: "Подключаю микрофон", en: "Connecting the microphone", kk: "Микрофон қосылуда" });
  if (phase === "connecting") return tx({ ru: "Соединяю", en: "Connecting", kk: "Байланыстырылуда" });
  if (phase === "over") return {
    declined: tx({ ru: "Звонок отклонён", en: "Call declined", kk: "Қоңырау қабылданбады" }), missed: tx({ ru: "Нет ответа", en: "No answer", kk: "Жауап жоқ" }), busy: tx({ ru: "Занято", en: "Busy", kk: "Бос емес" }),
    lost: tx({ ru: "Связь прервалась", en: "Connection lost", kk: "Байланыс үзілді" }), elsewhere: tx({ ru: "Ответили на другом устройстве", en: "Answered on another device", kk: "Басқа құрылғыда жауап берілді" }), done: tx({ ru: "Звонок завершён", en: "Call ended", kk: "Қоңырау аяқталды" }),
  }[call.reason ?? "done"];
  if (phase === "weak") return look.problem || tx({ ru: "Слабая связь", en: "Weak connection", kk: "Байланыс әлсіз" });
  return look.problem || (look.since ? clock(look.since, now) : "");
}

/** Calls of people: rings, shows the talk and stays with the person while they walk around the site. The Android app has its own. */
export function CallLayer() {
  const tx = useTx();
  const user = useCurrentUser();
  const look = useSyncExternalStore(watchCall, callNow, none);
  const [small, setSmall] = useState(false);
  const [now, setNow] = useState(0);
  const [devices, setDevices] = useState(false);
  const [proof, setProof] = useState(false);
  const [speaker, setSpeaker] = useState(() => (typeof window === "undefined" ? undefined : pickedDevices().audiooutput));
  const box = useRef<HTMLDivElement>(null);
  const id = user?.id;
  useEffect(() => { if (!id || appHas("calls") || !canCall()) return; return listenForCalls(); }, [id]);
  const phase = look?.phase;
  useEffect(() => { if (phase === "incoming" || phase === "dialing") return ring(phase === "incoming"); }, [phase]);
  useEffect(() => { if (!phase || phase === "incoming") setSmall(false); if (phase) box.current?.focus({ preventScroll: true }); }, [phase]);
  useEffect(() => { if (!phase) return; setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), 1_000); return () => window.clearInterval(timer); }, [phase]);
  const talking = Boolean(phase && phase !== "incoming" && phase !== "over");
  useEffect(() => { if (!talking) return; const ask = (event: BeforeUnloadEvent) => event.preventDefault(); const gone = () => hangUp(); window.addEventListener("beforeunload", ask); window.addEventListener("pagehide", gone); return () => { window.removeEventListener("beforeunload", ask); window.removeEventListener("pagehide", gone); }; }, [talking]);
  // The music gives way to the voice, and the screen does not go dark in the middle of a video talk.
  useEffect(() => { if (phase && phase !== "over" && readDeck().playing) pauseTrack(); if (!talking) setDevices(false); }, [phase, talking]);
  const watching = talking && Boolean(look?.camera || look?.screen || look?.peerCamera);
  useEffect(() => {
    if (!watching || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null, gone = false;
    const hold = () => { if (!document.hidden) void navigator.wakeLock.request("screen").then((next) => { if (gone) void next.release(); else lock = next; }, () => undefined); };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => { gone = true; document.removeEventListener("visibilitychange", hold); void lock?.release().catch(() => undefined); };
  }, [watching]);
  // The desktop program shows the ring over other windows and the talk in its own header.
  const outside = look && !(phase === "over") ? JSON.stringify({ id: look.call.id, phase: look.phase, name: look.call.peer.name.slice(0, 80), image: look.call.peer.image?.startsWith("/api/avatar/") ? look.call.peer.image.slice(0, 200) : null, video: look.call.video, since: look.since, microphone: look.microphone, camera: look.camera || look.screen, peerCamera: look.peerCamera }) : "";
  useEffect(() => { if (desktopHas("call")) void window.VvvionDesktop?.call?.(outside ? JSON.parse(outside) as Record<string, unknown> : null); }, [outside]);
  useEffect(() => {
    if (!desktopHas("call")) return;
    const act = (event: Event) => {
      const { name, room, video } = (event as CustomEvent<{ name?: string; room?: Parameters<typeof dial>[0]; video?: boolean }>).detail ?? {};
      // The program asks to call a person from its own chat. Saying "taken" keeps it from opening the page of the chat.
      if (name === "dial" && room?.id && room.peerId) { event.preventDefault(); void dial(room, video === true).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "")); return; }
      const now = callNow();
      if (!now) return;
      if (name === "answer" || name === "answer-voice") void accept(name === "answer" && now.call.video).catch((error: unknown) => toast.error(error instanceof Error ? error.message : ""));
      else if (name === "end") hangUp();
      else if (name === "microphone") setMicrophone(!now.microphone);
      else if (name === "camera") void setCamera(!now.camera).catch(() => undefined);
      else if (name === "open") setSmall(false);
    };
    window.addEventListener("vv-call-act", act);
    return () => window.removeEventListener("vv-call-act", act);
  }, []);
  if (!look) return null;
  const { call } = look;
  const said = words(look, tx, now);
  const fail = (work: Promise<void>) => void work.catch((error: unknown) => toast.error(error instanceof Error ? error.message : tx({ ru: "Не получилось", en: "That did not work", kk: "Шықпады" })));
  const name = call.peer.name || tx({ ru: "Участник", en: "Member", kk: "Қатысушы" });
  if (small && phase !== "over") return createPortal(<div className="cl-pill" role="status">
    <button type="button" onClick={() => setSmall(false)}>{name} {said}</button>
    <button type="button" onClick={hangUp} aria-label={tx({ ru: "Завершить звонок", en: "End the call", kk: "Қоңырауды аяқтау" })}><PhoneOff aria-hidden /></button>
    <Sound stream={look.remote} speaker={speaker} />
  </div>, document.body);
  const film = look.peerCamera && look.remote && (phase === "talking" || phase === "weak");
  const canShare = desktopHas("peer") || typeof navigator.mediaDevices?.getDisplayMedia === "function";
  return createPortal(<div ref={box} tabIndex={-1} className="cl" role="dialog" aria-modal="true" aria-label={`${said}: ${name}`}>
    {call.peer.image ? <div className="cl-back" style={{ backgroundImage: `url("${encodeURI(call.peer.image)}")` }} /> : null}
    {film ? <><Film stream={look.remote} className="cl-film" muted /><div className="cl-shade" /></> : null}
    <Sound stream={look.remote} speaker={speaker} />
    <header className="cl-top">
      {talking ? <button type="button" className="press cl-round" onClick={() => setSmall(true)} aria-label={tx({ ru: "Свернуть звонок", en: "Minimise the call", kk: "Қоңырауды жию" })}><ChevronDown aria-hidden /></button> : null}
      {film ? <div><strong>{name}</strong><span role="status">{said}</span></div> : <div />}
      {phase === "talking" && look.health && (look.health.loss > 0.05 || (look.health.rtt ?? 0) > 450) ? <span className="cl-net">{tx({ ru: "Слабая сеть", en: "Weak network", kk: "Желі әлсіз" })}</span> : null}
      {talking && !desktopHas("peer") ? <button type="button" className="press cl-round" aria-expanded={devices} onClick={() => setDevices((open) => !open)} aria-label={tx({ ru: "Микрофон, звук и камера", en: "Microphone, sound and camera", kk: "Микрофон, дыбыс және камера" })}><Settings2 aria-hidden /></button> : null}
    </header>
    {talking && look.signs ? <button type="button" className="press cl-signs" aria-expanded={proof} aria-label={tx({ ru: `Проверка звонка: ${look.signs.map((one) => one[1]).join(", ")}`, en: `Call check: ${look.signs.map((one) => one[2]).join(", ")}`, kk: `Қоңырауды тексеру: ${look.signs.map((one) => one[2]).join(", ")}` })} onClick={() => setProof((open) => !open)}>
      <span aria-hidden>{look.signs.map((one) => <span key={one[0]}>{one[0]}</span>)}</span>
      {proof ? <small>{tx({ ru: "Если у собеседника те же картинки в том же порядке, звонок никто не слушает.", en: "If the other side sees the same pictures in the same order, nobody is listening.", kk: "Әңгімелесушіңізде дәл осы суреттер осы ретпен тұрса, қоңырауды ешкім тыңдап отырған жоқ." })}</small> : null}
    </button> : null}
    {devices ? <Devices onSpeaker={setSpeaker} onError={fail} /> : null}
    <div className="cl-mid">{film ? null : <>
      <div className="cl-face" data-ring={phase === "incoming" || phase === "dialing" || undefined}><PersonFace name={name} image={call.peer.image} size={132} userId={call.peer.id} pressable={false} /></div>
      <h2>{name}</h2>
      <p role="status">{said}</p>
      {talking && !look.peerMicrophone ? <p>{tx({ ru: "Собеседник выключил микрофон", en: "The other side is muted", kk: "Әңгімелесушінің микрофоны өшірулі" })}</p> : null}
    </>}</div>
    {look.local ? <Film stream={look.local} className="cl-own" muted mirror={!look.screen} /> : null}
    <footer className="cl-bar">
      {phase === "incoming" ? <>
        <Key kind="end" label={tx({ ru: "Отклонить", en: "Decline", kk: "Қабылдамау" })} onClick={hangUp}><PhoneOff aria-hidden /></Key>
        {call.video ? <Key label={tx({ ru: "Без видео", en: "Voice only", kk: "Бейнесіз" })} onClick={() => fail(accept(false))}><Phone aria-hidden /></Key> : null}
        <Key kind="take" label={tx({ ru: "Ответить", en: "Answer", kk: "Жауап беру" })} onClick={() => fail(accept(call.video))}>{call.video ? <Video aria-hidden /> : <Phone aria-hidden />}</Key>
      </> : talking ? <>
        <Key on={look.microphone} label={tx({ ru: "Микрофон", en: "Microphone", kk: "Микрофон" })} onClick={() => setMicrophone(!look.microphone)}>{look.microphone ? <Mic aria-hidden /> : <MicOff aria-hidden />}</Key>
        <Key on={look.camera} label={tx({ ru: "Камера", en: "Camera", kk: "Камера" })} onClick={() => fail(setCamera(!look.camera))}>{look.camera ? <Video aria-hidden /> : <VideoOff aria-hidden />}</Key>
        {canShare ? <Key label={look.screen ? tx({ ru: "Убрать экран", en: "Stop sharing", kk: "Экранды жабу" }) : tx({ ru: "Экран", en: "Screen", kk: "Экран" })} onClick={() => fail(setScreen(!look.screen))}><Monitor aria-hidden /></Key> : null}
        <Key kind="end" label={tx({ ru: "Завершить", en: "End", kk: "Аяқтау" })} onClick={hangUp}><PhoneOff aria-hidden /></Key>
      </> : null}
    </footer>
  </div>, document.body);
}
