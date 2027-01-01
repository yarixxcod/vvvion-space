import { useEffect, useRef, useState, type ReactNode } from "react";
import { openPersonCard } from "@/components/yaronetic/person-card";
import { useTx } from "@/lib/lang";
import { motionUrl } from "@/lib/social/avatar-motion";
import { listFaceMarks } from "@/lib/social/premium";

type Marks = { admins: Set<string>; premiums: Set<string> };

let markCache: Marks | null = null;
let markLoad: Promise<void> | null = null;
const markSubs = new Set<(next: Marks) => void>();

function publish(next: Marks) {
  markCache = next;
  for (const fn of markSubs) fn(next);
}

function loadMarks() {
  if (markCache || markLoad) return;
  markLoad = listFaceMarks()
    .then((row) => publish({ admins: new Set(row.admins), premiums: new Set(row.premiums) }))
    .catch(() => publish({ admins: new Set(), premiums: new Set() }))
    .finally(() => {
      markLoad = null;
    });
}

export function refreshFaceMarks() {
  markCache = null;
  markLoad = null;
  loadMarks();
}

function useFaceMarks(userId?: string | null) {
  const [marks, setMarks] = useState<Marks>(() => markCache ?? { admins: new Set(), premiums: new Set() });
  useEffect(() => {
    const pull = (next: Marks) => setMarks(next);
    markSubs.add(pull);
    if (markCache) setMarks(markCache);
    else loadMarks();
    return () => {
      markSubs.delete(pull);
    };
  }, []);
  return {
    admin: Boolean(userId && marks.admins.has(userId)),
    premium: Boolean(userId && marks.premiums.has(userId)),
  };
}

/** From this size on a moving photo plays by itself; smaller faces stay still unless the place asks for it. */
const PLAYS_FROM = 80;
/** A silent loop over the still photo, only while it is seen. */
function MovingFace({ still, clip, size, onFail }: { still: string; clip: string; size: number; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [calm, setCalm] = useState(true);
  useEffect(() => {
    const ask = window.matchMedia("(prefers-reduced-motion: reduce)");
    const tell = () => setCalm(ask.matches);
    tell();
    ask.addEventListener("change", tell);
    return () => ask.removeEventListener("change", tell);
  }, []);
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    const seen = new IntersectionObserver((rows) => { if (rows.at(-1)?.isIntersecting) void node.play().catch(() => undefined); else node.pause(); });
    seen.observe(node);
    return () => seen.disconnect();
  }, [calm, clip]);
  if (calm) return <img src={still} alt="" className="person-photo" style={{ width: size, height: size }} onError={onFail} />;
  return <video ref={video} src={clip} poster={still} muted loop playsInline preload="auto" disablePictureInPicture aria-hidden="true" className="person-photo" style={{ width: size, height: size }} onError={() => setCalm(true)} />;
}

export function PersonFace({
  name,
  image,
  size = 36,
  userId,
  pressable = true,
  live = size >= PLAYS_FROM,
}: {
  name: string;
  image?: string | null;
  size?: number;
  userId?: string | null;
  pressable?: boolean;
  /** A moving photo plays here. */
  live?: boolean;
}) {
  const tx = useTx();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const { admin, premium } = useFaceMarks(userId);
  const letter = (name.trim()[0] || "?").toUpperCase();
  const face =
    !image || image === failedSrc ? (
      <span className="person-letter" style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.46)) }} aria-hidden="true">
        {letter}
      </span>
    ) : live && motionUrl(image) ? (
      <MovingFace still={image} clip={motionUrl(image)!} size={size} onFail={() => setFailedSrc(image)} />
    ) : (
      <img src={image} alt="" className="person-photo" style={{ width: size, height: size }} onError={() => setFailedSrc(image)} />
    );
  const body = mark(face, admin, premium, size, tx({ ru: "Администратор", en: "Administrator", kk: "Әкімші" }));
  if (!pressable || !userId) return body;
  return (
    <span
      role="button"
      tabIndex={0}
      className="inline-flex cursor-pointer rounded-full"
      aria-label={tx({ ru: `Профиль ${name}`, en: `Profile: ${name}`, kk: `Профиль: ${name}` })}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        openPersonCard(userId);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        openPersonCard(userId);
      }}
    >
      {body}
    </span>
  );
}

/** The check and the gem alone, for a face that already has a ring of its own. */
export function FaceBadges({ userId, size }: { userId: string; size: number }) {
  const { admin, premium } = useFaceMarks(userId);
  const tx = useTx();
  return <Badges admin={admin} premium={premium} size={size} adminLabel={tx({ ru: "Администратор", en: "Administrator", kk: "Әкімші" })} />;
}

function Badges({ admin, premium, size, adminLabel }: { admin: boolean; premium: boolean; size: number; adminLabel: string }) {
  if (size < 26) return null;
  const badge = Math.max(14, Math.round(size * (size > 80 ? 0.27 : 0.38)));
  return <>
      {admin ? (
        <span className="person-admin-check" style={{ width: badge, height: badge }} aria-label={adminLabel}>
          <svg viewBox="0 0 16 16" width={Math.max(8, badge - 6)} height={Math.max(8, badge - 6)} aria-hidden="true">
            <path d="M3.2 8.2 6.3 11.2 12.8 4.6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      ) : null}
      {premium ? (
        <span className="person-premium-gem" style={{ width: badge, height: badge }} aria-label="Premium">
          <svg viewBox="0 0 16 16" width={Math.max(8, badge - 6)} height={Math.max(8, badge - 6)} aria-hidden="true">
            <path d="M8 1.6 13.2 6.4 8 14.4 2.8 6.4Z" fill="currentColor" />
          </svg>
        </span>
      ) : null}
  </>;
}

function mark(face: ReactNode, admin: boolean, premium: boolean, size: number, adminLabel: string) {
  if (!admin && !premium) return face;
  const tiny = size < 26;
  const title = admin && premium ? `${adminLabel}, Premium` : admin ? adminLabel : "Premium";
  return (
    <span
      className={admin ? (premium ? "person-admin person-premium" : "person-admin") : "person-premium"}
      style={{
        width: size,
        height: size,
        boxShadow: tiny ? (admin ? "0 0 0 1.5px #ffe08a, 0 0 0 2.5px #b8860b" : "0 0 0 1.5px #f3eeff, 0 0 0 2.5px #6e5ad6") : undefined,
      }}
      title={title}
    >
      {face}
      <Badges admin={admin} premium={premium} size={size} adminLabel={adminLabel} />
    </span>
  );
}
