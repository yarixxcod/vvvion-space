import "cropperjs/dist/cropper.css";
import "./photo-editor.css";
import Cropper from "cropperjs";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Crop, FlipHorizontal2, RotateCw, SlidersHorizontal, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { useTx } from "@/lib/lang";
import type { PhotoAsk } from "@/lib/photo/edit";
import { EVEN, paint, PHOTO_FILTERS, photoMatrix, type PhotoFilterId, type Tune } from "@/lib/photo/filter";

const values = (id: PhotoFilterId, tune: Tune) => photoMatrix(id, tune).map((value) => value.toFixed(4)).join(" ");

/** Cutting is done by Cropper.js; the colours are ours, so the saved photo looks exactly like the preview. */
export default function PhotoEditor({ ask }: { ask: PhotoAsk }) {
  const tx = useTx();
  const title = useId();
  const [url, setUrl] = useState("");
  const [tab, setTab] = useState<"crop" | "looks" | "tune">("crop");
  const [shape, setShape] = useState(ask.square ? "1" : "free");
  const [filter, setFilter] = useState<PhotoFilterId>("none");
  const [tune, setTune] = useState<Tune>(EVEN);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const cropper = useRef<Cropper | null>(null);
  const flipped = useRef(1);
  const askRef = useRef(ask);
  askRef.current = ask;
  useEffect(() => { const next = URL.createObjectURL(ask.file); setUrl(next); return () => URL.revokeObjectURL(next); }, [ask.file]);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    // Dialogs underneath treat outside touches and focus as a reason to close.
    const stay = (event: Event) => event.stopPropagation();
    const kinds = ["pointerdown", "mousedown", "touchstart", "focusin", "focusout", "keydown"];
    for (const kind of kinds) node.addEventListener(kind, stay);
    const back = pushBackLayer(() => askRef.current.done(null));
    return () => { back(); for (const kind of kinds) node.removeEventListener(kind, stay); node.close(); };
  }, []);
  useEffect(() => {
    const box = image.current;
    if (!box || !url) return;
    const made = new Cropper(box, { viewMode: 1, autoCropArea: 1, dragMode: "move", background: false, aspectRatio: ask.square ? 1 : Number.NaN, checkOrientation: false, ready: () => setReady(true) });
    cropper.current = made;
    return () => { cropper.current = null; setReady(false); made.destroy(); };
  }, [url, ask.square]);

  async function save() {
    const made = cropper.current;
    if (!made || busy) return;
    setBusy(true);
    try {
      const most = ask.most ?? 2_560;
      const canvas = made.getCroppedCanvas({ maxWidth: most, maxHeight: most, imageSmoothingQuality: "high" });
      const pen = canvas?.getContext("2d");
      if (!canvas || !pen) throw new Error("canvas");
      const matrix = photoMatrix(filter, tune);
      const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
      paint(pixels.data, matrix);
      pen.putImageData(pixels, 0, 0);
      const type = ask.file.type === "image/png" ? "image/png" : "image/jpeg";
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
      if (!blob) throw new Error("blob");
      ask.done(new File([blob], ask.file.name.replace(/\.[^.]{1,5}$/, "") + (type === "image/png" ? ".png" : ".jpg"), { type, lastModified: Date.now() }));
    } catch {
      setBusy(false);
      toast.error(tx({ ru: "Не удалось сохранить фото", en: "Could not save the photo", kk: "Фото сақталмады" }));
    }
  }
  const shapes = [["free", tx({ ru: "Свободно", en: "Free", kk: "Еркін" })], ["1", "1:1"], [String(4 / 5), "4:5"], [String(3 / 4), "3:4"], [String(16 / 9), "16:9"], [String(9 / 16), "9:16"]] as const;
  const sliders = [["light", tx({ ru: "Яркость", en: "Brightness", kk: "Жарықтық" })], ["contrast", tx({ ru: "Контраст", en: "Contrast", kk: "Контраст" })], ["colour", tx({ ru: "Насыщенность", en: "Saturation", kk: "Қанықтық" })], ["warmth", tx({ ru: "Теплота", en: "Warmth", kk: "Жылылық" })]] as const;
  return createPortal(<dialog ref={dialog} className="phe" aria-labelledby={title} onCancel={(event) => { event.preventDefault(); ask.done(null); }}>
    <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
      <filter id="phe-tone" colorInterpolationFilters="sRGB"><feColorMatrix values={values(filter, tune)} /></filter>
      {PHOTO_FILTERS.map((item) => <filter key={item.id} id={`ph-${item.id}`} colorInterpolationFilters="sRGB"><feColorMatrix values={values(item.id, EVEN)} /></filter>)}
    </svg>
    <header className="phe-top">
      <button type="button" className="press" onClick={() => ask.done(null)}>{tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}</button>
      <h2 id={title} className="text-sm">{tx({ ru: "Редактор фото", en: "Photo editor", kk: "Фото редакторы" })}</h2>
      <button type="button" className="press" disabled={!ready || busy} onClick={() => void save()}>{tx({ ru: "Готово", en: "Done", kk: "Дайын" })}</button>
    </header>
    <div className="phe-stage">{url ? <img ref={image} src={url} alt="" /> : null}</div>
    <div className="phe-tools">
      {tab === "crop" ? <div className="phe-row">
        <button type="button" className="press" onClick={() => cropper.current?.rotate(90)}><RotateCw aria-hidden />{tx({ ru: "Повернуть", en: "Rotate", kk: "Бұру" })}</button>
        <button type="button" className="press" onClick={() => { flipped.current *= -1; cropper.current?.scaleX(flipped.current); }}><FlipHorizontal2 aria-hidden />{tx({ ru: "Отразить", en: "Flip", kk: "Айналдыру" })}</button>
        {ask.square ? null : shapes.map(([id, label]) => <button key={id} type="button" className="press" aria-pressed={shape === id} onClick={() => { setShape(id); cropper.current?.setAspectRatio(id === "free" ? Number.NaN : Number(id)); }}>{label}</button>)}
      </div> : null}
      {tab === "looks" ? <div className="phe-row phe-looks">{PHOTO_FILTERS.map((item) => <button key={item.id} type="button" className="press" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>
        <img src={url} alt="" style={{ filter: `url(#ph-${item.id})` }} />{tx(item.label)}
      </button>)}</div> : null}
      {tab === "tune" ? <div className="phe-tune">{sliders.map(([id, label]) => <label key={id}>{label}
        <input type="range" min={-100} max={100} value={tune[id]} onChange={(event) => setTune((now) => ({ ...now, [id]: Number(event.target.value) }))} /><output>{tune[id]}</output>
      </label>)}</div> : null}
      <div className="phe-row" role="tablist">
        {([["crop", Crop, tx({ ru: "Обрезка", en: "Crop", kk: "Қию" })], ["looks", Wand2, tx({ ru: "Эффекты", en: "Effects", kk: "Эффекттер" })], ["tune", SlidersHorizontal, tx({ ru: "Настройка", en: "Adjust", kk: "Реттеу" })]] as const).map(([id, Icon, label]) =>
          <button key={id} type="button" role="tab" aria-selected={tab === id} aria-pressed={tab === id} className="press" onClick={() => setTab(id)}><Icon aria-hidden />{label}</button>)}
      </div>
    </div>
  </dialog>, document.body);
}
