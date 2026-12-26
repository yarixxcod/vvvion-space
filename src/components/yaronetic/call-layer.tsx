import "./call-layer.css";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Mic, MicOff, Monitor, Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import { toast } from "sonner";
import { PersonFace } from "./person-face";
import { appHas } from "@/lib/app-bridge";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { accept, callNow, hangUp, listenForCalls, setCamera, setMicrophone, setScreen, watchCall, type CallLook } from "@/lib/calls/client";
import { ring } from "@/lib/calls/ring";
import { useTx } from "@/lib/lang";

const none = () => null;
const clock = (from: number, now: number) => { const all = Math.max(0, Math.floor((now - from) / 1000)); const h = Math.floor(all / 3600); return `${h ? `${h}:` : ""}${String(Math.floor(all / 60) % 60).padStart(h ? 2 : 1, "0")}:${String(all % 60).padStart(2, "0")}`; };

function Film({ stream, muted, className, mirror, fit }: { stream: MediaStream | null; muted?: boolean; className: string; mirror?: boolean; fit?: "contain" }) {
  const box = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (box.current && box.current.srcObject !== stream) { box.current.srcObject = stream; void box.current.play().catch(() => undefined); } }, [stream]);
  return <video ref={box} className={className} autoPlay playsInline muted={muted} data-mirror={mirror || undefined} data-fit={fit} />;
}
function Sound({ stream }: { stream: MediaStream | null }) {
  const box = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (box.current) { box.current.srcObject = stream; void box.current.play().catch(() => undefined); } }, [stream]);
  return <audio ref={box} autoPlay />;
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
  return look.since ? clock(look.since, now) : "";
}

/** Calls of people: rings, shows the talk and stays with the person while they walk around the site. The Android app has its own. */
export function CallLayer() {
  const tx = useTx();
  const user = useCurrentUser();
  const look = useSyncExternalStore(watchCall, callNow, none);
  const [small, setSmall] = useState(false);
  const [now, setNow] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const id = user?.id;
  useEffect(() => { if (!id || appHas("calls") || typeof RTCPeerConnection === "undefined") return; return listenForCalls(); }, [id]);
  const phase = look?.phase;
  useEffect(() => { if (phase === "incoming" || phase === "dialing") return ring(phase === "incoming"); }, [phase]);
  useEffect(() => { if (!phase || phase === "incoming") setSmall(false); if (phase) box.current?.focus({ preventScroll: true }); }, [phase]);
  useEffect(() => { if (!phase) return; setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), 1_000); return () => window.clearInterval(timer); }, [phase]);
  const talking = Boolean(phase && phase !== "incoming" && phase !== "over");
  useEffect(() => { if (!talking) return; const ask = (event: BeforeUnloadEvent) => event.preventDefault(); const gone = () => hangUp(); window.addEventListener("beforeunload", ask); window.addEventListener("pagehide", gone); return () => { window.removeEventListener("beforeunload", ask); window.removeEventListener("pagehide", gone); }; }, [talking]);
  if (!look) return null;
  const { call } = look;
  const said = words(look, tx, now);
  const fail = (work: Promise<void>) => void work.catch((error: unknown) => toast.error(error instanceof Error ? error.message : tx({ ru: "Не получилось", en: "That did not work", kk: "Шықпады" })));
  const name = call.peer.name || tx({ ru: "Участник", en: "Member", kk: "Қатысушы" });
  if (small && phase !== "over") return createPortal(<div className="cl-pill" role="status">
    <button type="button" onClick={() => setSmall(false)}>{name} {said}</button>
    <button type="button" onClick={hangUp} aria-label={tx({ ru: "Завершить звонок", en: "End the call", kk: "Қоңырауды аяқтау" })}><PhoneOff aria-hidden /></button>
    <Sound stream={look.remote} />
  </div>, document.body);
  const film = look.peerCamera && look.remote && (phase === "talking" || phase === "weak");
  const canShare = typeof navigator.mediaDevices?.getDisplayMedia === "function";
  return createPortal(<div ref={box} tabIndex={-1} className="cl" role="dialog" aria-modal="true" aria-label={`${said}: ${name}`}>
    {call.peer.image ? <div className="cl-back" style={{ backgroundImage: `url("${encodeURI(call.peer.image)}")` }} /> : null}
    {film ? <><Film stream={look.remote} className="cl-film" muted /><div className="cl-shade" /></> : null}
    <Sound stream={look.remote} />
    <header className="cl-top">
      {talking ? <button type="button" className="press cl-round" onClick={() => setSmall(true)} aria-label={tx({ ru: "Свернуть звонок", en: "Minimise the call", kk: "Қоңырауды жию" })}><ChevronDown aria-hidden /></button> : null}
      {film ? <div><strong>{name}</strong><span role="status">{said}</span></div> : <div />}
    </header>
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
