import { useEffect, useRef, useState } from "react";
import { FolderOpen, Images } from "lucide-react";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { appVersionAtLeast } from "@/lib/desktop-shell";
import { txNow, useTx } from "@/lib/lang";
import { filesAccept, galleryAccept, PICK_MAX } from "@/lib/pick-files";
import "./file-tile.css";

const isPhone = () => window.matchMedia("(pointer: coarse)").matches;
/** iOS already asks "Photo library / Camera / Files" by itself. */
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/** Since 4.0.5 the Android app asks with its own sheet (camera, photos, files), so a second question here is in the way. */
const appAsks = () => appVersionAtLeast(4, 0, 5);
const isPicker = (target: EventTarget | null): target is HTMLInputElement =>
  target instanceof HTMLInputElement && target.type === "file" && !target.disabled && !target.webkitdirectory && !target.hasAttribute("capture");

/** One question for every file button of the site: gallery or files. The page's own
 * input then opens with a narrower request, so each form keeps its usual rules. */
export function PickSheet() {
  const tx = useTx();
  const dialog = useRef<HTMLDialogElement>(null);
  const passing = useRef<HTMLInputElement | null>(null);
  const [input, setInput] = useState<HTMLInputElement | null>(null);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!isPicker(target) || passing.current === target || !isPhone() || isApple() || appAsks() || galleryAccept(target.accept) === null) return;
      event.preventDefault();
      setInput(target);
    };
    const onChange = (event: Event) => {
      const target = event.target;
      if (!isPicker(target) || !isPhone() || !target.files || target.files.length <= PICK_MAX) return;
      const few = new DataTransfer();
      for (const file of [...target.files].slice(0, PICK_MAX)) few.items.add(file);
      target.files = few.files;
      toast(txNow({ ru: `За раз можно выбрать до ${PICK_MAX} файлов. Взяли первые ${PICK_MAX}.`, en: `Up to ${PICK_MAX} files at a time. The first ${PICK_MAX} were taken.`, kk: `Бір ретте ${PICK_MAX} файлға дейін. Алғашқы ${PICK_MAX} алынды.` }));
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("change", onChange, true); };
  }, []);

  useEffect(() => {
    const node = dialog.current;
    if (!node || !input) return;
    node.showModal();
    // Dialogs underneath treat outside touches and focus as a reason to close.
    const stay = (event: Event) => event.stopPropagation();
    const kinds = ["pointerdown", "mousedown", "touchstart", "focusin", "focusout", "keydown"];
    for (const kind of kinds) node.addEventListener(kind, stay);
    const back = pushBackLayer(() => setInput(null));
    return () => { back(); for (const kind of kinds) node.removeEventListener(kind, stay); node.close(); };
  }, [input]);

  function choose(kind: "gallery" | "files") {
    const target = input;
    setInput(null);
    if (!target) return;
    const usual = target.getAttribute("accept");
    target.accept = kind === "gallery" ? galleryAccept(usual ?? "") ?? "" : filesAccept(usual ?? "");
    passing.current = target;
    target.click();
    passing.current = null;
    // The phone has read the request by now; the form gets its own rule back.
    setTimeout(() => { if (usual === null) target.removeAttribute("accept"); else target.setAttribute("accept", usual); }, 1_000);
  }

  if (!input) return null;
  return (
    <dialog ref={dialog} className="pick-sheet" aria-label={tx({ ru: "Откуда взять файл", en: "Where to take the file from", kk: "Файлды қайдан алу" })}
      onCancel={(event) => { event.preventDefault(); setInput(null); }} onClick={(event) => { if (event.target === event.currentTarget) setInput(null); }}>
      <div className="pick-options">
        <button type="button" className="press" onClick={() => choose("gallery")}><Images aria-hidden />{tx({ ru: "Галерея", en: "Gallery", kk: "Галерея" })}</button>
        <button type="button" className="press" onClick={() => choose("files")}><FolderOpen aria-hidden />{tx({ ru: "Файлы", en: "Files", kk: "Файлдар" })}</button>
      </div>
      {input.multiple ? <p className="mt-3 text-center text-xs text-muted">{tx({ ru: `До ${PICK_MAX} файлов за раз`, en: `Up to ${PICK_MAX} files at a time`, kk: `Бір ретте ${PICK_MAX} файлға дейін` })}</p> : null}
    </dialog>
  );
}
