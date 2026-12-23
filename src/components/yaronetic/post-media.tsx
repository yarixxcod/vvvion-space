import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Heart, X } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { FileTile } from "@/components/yaronetic/file-tile";
import { FileVideo } from "@/components/yaronetic/fit-video";
import type { FeedFile } from "@/lib/social/feed";
import { pushBackLayer } from "@/lib/app-back";
import { cn } from "@/lib/utils";

export function PostAttachments({ files, urlFor, onLike }: { files: FeedFile[]; urlFor: (file: FeedFile) => string; onLike?: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [heart, setHeart] = useState(false);
  const last = useRef(0);
  const wait = useRef(0);
  const images = files.filter((file) => file.kind === "image");
  const videos = files.filter((file) => file.kind === "video");
  const docs = files.filter((file) => file.kind === "file");
  if (!files.length) return null;

  function tap(src: string) {
    const now = performance.now();
    if (onLike && now - last.current <= 300) {
      last.current = 0;
      window.clearTimeout(wait.current);
      onLike();
      setHeart(true);
      window.setTimeout(() => setHeart(false), 400);
      return;
    }
    last.current = now;
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => setOpen(src), onLike ? 280 : 0);
  }

  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 ? (
        <div className={cn("relative grid gap-2", images.length === 1 ? "max-w-[30rem] grid-cols-1" : images.length > 4 ? "grid-cols-3" : "grid-cols-2")}>
          {images.map((file, index) => {
            const src = urlFor(file);
            const lead = images.length === 3 && index === 0;
            return (
              <button
                key={file.id}
                type="button"
                className={cn(
                  "press w-full overflow-hidden rounded-2xl bg-subtle",
                  lead && "col-span-2 aspect-video",
                  !lead && "aspect-square",
                )}
                onClick={() => tap(src)}
              >
                <img
                  src={src}
                  alt={file.name}
                  className="h-full w-full bg-subtle object-cover"
                />
              </button>
            );
          })}
          {heart ? <Heart className="heart-pop pointer-events-none absolute top-1/2 left-1/2 size-16 fill-white text-white" /> : null}
        </div>
      ) : null}
      {videos.map((file) => (
        <FileVideo key={file.id} src={urlFor(file)} name={file.name} />
      ))}
      {docs.length > 0 ? (
        <div className="ft-wrap">
          {docs.map((file) => <FileTile key={file.id} name={file.name} mime={file.mime} size={file.size} href={urlFor(file)} download={file.name} />)}
        </div>
      ) : null}
      {open ? <PhotoLightbox src={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function PhotoLightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const start = useRef({ y: 0, on: false });
  useEffect(() => setNode(document.body), []);
  useEffect(() => pushBackLayer(() => closeRef.current()), []);
  if (!node) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse") return;
        start.current = { y: event.clientY, on: true };
      }}
      onPointerUp={(event) => {
        if (!start.current.on) return;
        start.current.on = false;
        if (event.clientY - start.current.y >= 96) onClose();
      }}
    >
      <div className="absolute top-3 left-3 md:hidden">
        <BackButton onClick={onClose} label="Назад" className="text-white" />
      </div>
      <button
        type="button"
        className="press absolute top-4 right-4 hidden size-11 items-center justify-center rounded-2xl bg-elev text-fg md:inline-flex"
        aria-label="Закрыть фото"
        onClick={onClose}
      >
        <X className="size-4" />
      </button>
      <img src={src} alt="" className="max-h-[90dvh] max-w-full rounded-2xl object-contain" onClick={(event) => event.stopPropagation()} />
    </div>,
    node,
  );
}
