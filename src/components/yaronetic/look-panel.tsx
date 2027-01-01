import { Camera, Loader2, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PetFace } from "./look-face";
import { FACE_VARIANTS, type FaceVariant } from "./model-face";
import { pushBackLayer } from "@/lib/app-back";
import { haptic } from "@/lib/haptic";
import { useTx } from "@/lib/lang";
import { drawPetLook, getPetLooks } from "@/lib/pet/pet";
import { MOST_WORDS, type LookCode } from "@/lib/pet/look-core";
import type { LookShelf } from "@/lib/pet/look.server";

/** Small enough to send and large enough for a model to see the markings of a cat. */
async function shrink(file: File): Promise<string> {
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" }), scale = Math.min(1, 896 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale)); canvas.height = Math.max(1, Math.round(picture.height * scale));
  const paper = canvas.getContext("2d")!;
  paper.fillStyle = "#fff"; paper.fillRect(0, 0, canvas.width, canvas.height); paper.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL("image/jpeg", .84);
}

/** Under the pet, in place of the tray: a picture, words, and the looks it already has. The pet above changes while it is drawn. */
export function LookPanel({ face, drawing, parts, said, onDraw, onWear, onDrop, onFace, onClose }: {
  face: FaceVariant; drawing: boolean; parts: number; said: (err: unknown) => void; onDraw: (id: string) => void; onWear: (id: string, code: LookCode | null) => Promise<void>; onDrop: (id: string) => Promise<void>; onFace: (face: FaceVariant) => Promise<void>; onClose: () => void;
}) {
  const tx = useTx();
  const [shelf, setShelf] = useState<LookShelf | null>(null), [text, setText] = useState(""), [image, setImage] = useState(""), [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null), close = useRef(onClose);
  close.current = onClose;
  const load = () => getPetLooks().then(setShelf).catch(said);
  useEffect(() => pushBackLayer(() => close.current()), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!drawing) void load(); }, [drawing]);
  const take = async (picked: File | undefined) => {
    if (!picked) return;
    try { setImage(await shrink(picked)); haptic("light"); } catch { toast.error(tx({ ru: "Эту картинку открыть не удалось. Выберите другую", en: "This picture did not open. Choose another one", kk: "Бұл сурет ашылмады. Басқасын таңдаңыз" })); }
  };
  const draw = async () => {
    if (busy || drawing) return;
    setBusy(true);
    try { const job = await drawPetLook({ data: { text: text.trim(), image } }); setText(""); setImage(""); haptic("success"); onDraw(job.id); } catch (err) { said(err); } finally { setBusy(false); }
  };
  const wear = async (id: string, code: LookCode | null) => { if (busy) return; setBusy(true); try { await onWear(id, code); setShelf((old) => old && { ...old, worn: id || null }); } catch { /* it has been told */ } finally { setBusy(false); } };
  const choose = async (next: FaceVariant) => { if (busy) return; setBusy(true); try { await onFace(next); setShelf((old) => old && { ...old, worn: null }); } catch { /* it has been told */ } finally { setBusy(false); } };
  const drop = async (id: string) => { if (busy) return; setBusy(true); try { await onDrop(id); await load(); } finally { setBusy(false); } };
  const ready = Boolean(image) || text.trim().length > 1, empty = shelf !== null && shelf.left < 1, worn = shelf?.worn ?? "";
  return <div className="lkp">
    <div className="lkp-line"><h2>{tx({ ru: "Внешность", en: "Look", kk: "Келбеті" })}</h2><button type="button" className="press fs-round" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}><X className="size-5" /></button></div>
    {drawing ? <div className="lkp-work" role="status"><Loader2 className="size-5 animate-spin" aria-hidden="true" /><span>{parts ? tx({ ru: `Рисую. Деталей уже ${parts}`, en: `Drawing. ${parts} details so far`, kk: `Салып жатырмын. Бөлшектер: ${parts}` }) : tx({ ru: "Рассматриваю и придумываю", en: "Looking and thinking it up", kk: "Қарап, ойлап жатырмын" })}<small>{tx({ ru: "Обычно это меньше двух минут. Экран можно закрыть", en: "It usually takes less than two minutes. You may close the screen", kk: "Әдетте екі минуттан аз. Экранды жабуға болады" })}</small></span></div> : <>
      <div className="lkp-ask">
        {image ? <button type="button" className="press lkp-photo" aria-label={tx({ ru: "Убрать картинку", en: "Remove the picture", kk: "Суретті алып тастау" })} onClick={() => setImage("")}><img src={image} alt="" /><X className="size-4" /></button>
          : <button type="button" className="press lkp-photo" aria-label={tx({ ru: "Добавить картинку", en: "Add a picture", kk: "Сурет қосу" })} onClick={() => file.current?.click()}><Camera className="size-6" /></button>}
        <textarea rows={2} maxLength={MOST_WORDS} value={text} placeholder={tx({ ru: "Рыжий кот в очках и зелёном шарфе", en: "A ginger cat in glasses and a green scarf", kk: "Көзілдірік пен жасыл шарф таққан жирен мысық" })} aria-label={tx({ ru: "Каким он должен быть", en: "What it should be like", kk: "Ол қандай болуы керек" })} onChange={(event) => setText(event.target.value)} />
        <input ref={file} type="file" accept="image/*" hidden onChange={(event) => { void take(event.target.files?.[0]); event.target.value = ""; }} />
      </div>
      <button type="button" className="press lkp-go" disabled={!ready || busy || empty} onClick={() => void draw()}><Sparkles size={19} aria-hidden="true" />{tx({ ru: "Преобразить", en: "Transform", kk: "Өзгерту" })}</button>
      <p className="lkp-note">{empty ? tx({ ru: `На сегодня превращения закончились: их ${shelf.limit} за сутки`, en: `No more transformations today: ${shelf.limit} a day`, kk: `Бүгінгі өзгертулер бітті: тәулігіне ${shelf.limit}` }) : tx({ ru: `Картинка, описание или всё вместе.${shelf ? ` Сегодня осталось ${shelf.left}` : ""}`, en: `A picture, words or both.${shelf ? ` ${shelf.left} left today` : ""}`, kk: `Сурет, сипаттама немесе екеуі де.${shelf ? ` Бүгін қалды: ${shelf.left}` : ""}` })}</p>
    </>}
    <div className="lkp-row" role="group" aria-label={tx({ ru: "Готовые фигуры", en: "Ready figures", kk: "Дайын фигуралар" })}>
      {FACE_VARIANTS.map((item) => <button key={item.id} type="button" className="press lkp-look lkp-ready" aria-label={tx(item.label)} aria-pressed={!worn && face === item.id} disabled={drawing || busy} onClick={() => void choose(item.id)}><PetFace variant={item.id} size={46} /></button>)}
    </div>
    {shelf?.looks.length ? <div className="lkp-row" role="group" aria-label={tx({ ru: "Мои облики", en: "My looks", kk: "Менің келбеттерім" })}>
      {shelf?.looks.map((look) => <div key={look.id} className="lkp-look" data-on={worn === look.id}>
        <button type="button" className="press" aria-pressed={worn === look.id} disabled={drawing} onClick={() => void wear(look.id, look.code)}><PetFace look={look.code} variant={face} size={56} /><span>{look.title || tx({ ru: "Без имени", en: "No name", kk: "Атаусыз" })}</span></button>
        {worn === look.id && !drawing ? <button type="button" className="press lkp-drop" aria-label={tx({ ru: "Удалить облик", en: "Delete the look", kk: "Келбетті жою" })} onClick={() => void drop(look.id)}><Trash2 size={15} /></button> : null}
      </div>)}
    </div> : null}
  </div>;
}
