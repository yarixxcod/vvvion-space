import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { Spinner } from "@/components/yaronetic/spinner";
import { LoaderMark } from "@/components/yaronetic/page-loader";
import { useTx } from "@/lib/lang";
import { addPackSticker, changeStickerPack, createStickerPack, myStickerPacks, stickerPackOf } from "@/lib/social/sticker-packs";
import type { StickerPackView } from "@/lib/social/sticker-packs-core";
import { stickerFile } from "@/lib/social/sticker-image";
import "./sticker-packs.css";

let kept: StickerPackView[] | null = null;
const said = (error: unknown, other: string) => toast.error(error instanceof Error && error.message ? error.message : other);

/** Own and added packs. They stay in memory, so the picker opens at once the next time. */
export function useStickerPacks(on: boolean) {
  const [packs, setPacks] = useState(kept);
  useEffect(() => {
    if (!on) return;
    let gone = false;
    void myStickerPacks().then((rows) => { kept = rows; if (!gone) setPacks(rows); }).catch(() => undefined);
    return () => { gone = true; };
  }, [on]);
  const put = useCallback((pack: StickerPackView, drop = false) => {
    const rest = (kept ?? []).filter((item) => item.id !== pack.id);
    kept = drop ? rest : [pack, ...rest];
    setPacks(kept);
  }, []);
  return { packs, put };
}

export function NewPack({ onMade }: { onMade: (pack: StickerPackView) => void }) {
  const tx = useTx();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  async function make(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!title.trim() || busy) return;
    setBusy(true);
    try { onMade(await createStickerPack({ data: title })); } catch (error) { said(error, tx({ ru: "Набор не создан", en: "The pack was not created", kk: "Жинақ жасалмады" })); }
    setBusy(false);
  }
  return (
    <div className="sp">
      <p className="px-1 text-sm">{tx({ ru: "Свой набор: назовите его и добавьте картинки PNG или WebP.", en: "Your own pack: name it and add PNG or WebP pictures.", kk: "Өз жинағыңыз: атау беріп, PNG не WebP суреттерін қосыңыз." })}</p>
      {/* The picker lives inside the form of the message, and a form cannot hold another one. */}
      <div className="flex gap-1.5">
        <input type="text" value={title} maxLength={40} autoFocus onChange={(event) => setTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void make(event); }}
          placeholder={tx({ ru: "Название набора", en: "Pack name", kk: "Жинақ атауы" })} aria-label={tx({ ru: "Название набора", en: "Pack name", kk: "Жинақ атауы" })} />
        <button type="button" className="press sp-wide" disabled={!title.trim() || busy} onClick={(event) => void make(event)}>{busy ? <Spinner /> : tx({ ru: "Создать", en: "Create", kk: "Жасау" })}</button>
      </div>
    </div>
  );
}

export function OwnPack({ pack, disabled, onPick, onPack, onGone }: { pack: StickerPackView; disabled?: boolean; onPick: (code: string) => void; onPack: (pack: StickerPackView) => void; onGone: () => void }) {
  const tx = useTx();
  const picker = useRef<HTMLInputElement>(null);
  const [edit, setEdit] = useState(false);
  const [left, setLeft] = useState(0);
  const [sure, setSure] = useState(false);
  const failed = tx({ ru: "Не получилось", en: "That did not work", kk: "Болмады" });

  async function take(files: File[]) {
    setLeft(files.length);
    for (const [at, file] of files.entries()) {
      try { onPack(await addPackSticker({ data: { id: pack.id, data: await stickerFile(file) } })); }
      catch (error) { said(error, failed); }
      setLeft(files.length - at - 1);
    }
  }
  async function change(op: "delete" | "remove" | "drop-sticker", stickerId = "") {
    try {
      await changeStickerPack({ data: { op, id: pack.id, stickerId } });
      if (op === "drop-sticker") onPack({ ...pack, items: pack.items.filter((item) => item.id !== stickerId) }); else onGone();
    } catch (error) { said(error, failed); }
  }
  return (
    <div className="sp">
      <div className="sp-head">
        <p>{pack.mine ? tx({ ru: `Стикеров: ${pack.items.length}`, en: `Stickers: ${pack.items.length}`, kk: `Стикер: ${pack.items.length}` }) : tx({ ru: `Автор: ${pack.author}`, en: `By ${pack.author}`, kk: `Авторы: ${pack.author}` })}</p>
        {pack.mine && edit ? <button type="button" className="press sp-danger" onClick={() => { if (sure) void change("delete"); else setSure(true); }}>{sure ? tx({ ru: "Точно удалить?", en: "Really delete?", kk: "Шынымен жою ма?" }) : tx({ ru: "Удалить набор", en: "Delete pack", kk: "Жинақты жою" })}</button> : null}
        {pack.mine ? <button type="button" className="press" aria-pressed={edit} onClick={() => { setEdit(!edit); setSure(false); }}>{edit ? tx({ ru: "Готово", en: "Done", kk: "Дайын" }) : tx({ ru: "Изменить", en: "Edit", kk: "Өзгерту" })}</button>
          : <button type="button" className="press" onClick={() => void change("remove")}>{tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}</button>}
      </div>
      <div className="sp-grid">
        {pack.mine ? <button type="button" className="press sp-cell sp-add" disabled={left > 0} onClick={() => picker.current?.click()} aria-label={tx({ ru: "Добавить стикеры PNG или WebP", en: "Add PNG or WebP stickers", kk: "PNG не WebP стикер қосу" })}>{left ? <LoaderMark /> : <Plus aria-hidden />}</button> : null}
        {pack.items.map((item) => edit
          ? <div key={item.id} className="sp-cell" data-edit><img src={item.url} alt="" className="size-16 object-contain" /><button type="button" className="press sp-x" aria-label={tx({ ru: "Убрать стикер", en: "Remove the sticker", kk: "Стикерді алып тастау" })} onClick={() => void change("drop-sticker", item.id)}><X aria-hidden /></button></div>
          : <button key={item.id} type="button" className="press sp-cell" disabled={disabled} aria-label={tx({ ru: "Отправить стикер", en: "Send the sticker", kk: "Стикерді жіберу" })} onClick={() => onPick(item.code)}><img src={item.url} alt="" loading="lazy" decoding="async" className="size-16 object-contain" /></button>)}
      </div>
      <input ref={picker} type="file" accept="image/png,image/webp" multiple hidden onChange={(event) => { const files = [...(event.target.files ?? [])].slice(0, 60); event.target.value = ""; if (files.length) void take(files); }} />
    </div>
  );
}

/** Opens from a sticker in a message: the whole pack and a button to keep it. */
export function PackSheet({ code, onClose }: { code: string; onClose: () => void }) {
  const tx = useTx();
  const [pack, setPack] = useState<StickerPackView | null>(null);
  const [lost, setLost] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    stickerPackOf({ data: code.replace(/^u-/, "") }).then((next) => { if (!gone) setPack(next); }).catch((error: unknown) => { if (!gone) setLost(error instanceof Error && error.message ? error.message : "Набор не найден"); });
    return () => { gone = true; };
  }, [code]);
  async function toggle() {
    if (!pack) return;
    setBusy(true);
    try { kept = await changeStickerPack({ data: { op: pack.added ? "remove" : "add", id: pack.id } }); setPack({ ...pack, added: !pack.added }); }
    catch (error) { said(error, tx({ ru: "Не получилось", en: "That did not work", kk: "Болмады" })); }
    setBusy(false);
  }
  return (
    <HoldSheet title={pack?.title ?? tx({ ru: "Набор стикеров", en: "Sticker pack", kk: "Стикер жинағы" })} onClose={onClose}>
      <div className="sp-sheet">
        <div><h2>{pack?.title ?? tx({ ru: "Набор стикеров", en: "Sticker pack", kk: "Стикер жинағы" })}</h2>
          {pack ? <p className="text-sm text-muted">{pack.mine ? tx({ ru: "Ваш набор", en: "Your pack", kk: "Сіздің жинағыңыз" }) : pack.author}</p> : null}</div>
        {pack ? <div className="sp-grid">{pack.items.map((item) => <span key={item.id} className="sp-cell"><img src={item.url} alt="" loading="lazy" className="size-16 object-contain" /></span>)}</div>
          : lost ? <p className="text-sm text-muted">{lost}</p> : <LoaderMark className="py-6" />}
        {pack && !pack.mine ? <button type="button" className="press sp-wide" data-quiet={pack.added || undefined} disabled={busy} onClick={() => void toggle()}>
          {pack.added ? tx({ ru: "Убрать набор", en: "Remove the pack", kk: "Жинақты алып тастау" }) : tx({ ru: "Добавить набор", en: "Add the pack", kk: "Жинақты қосу" })}</button> : null}
      </div>
    </HoldSheet>
  );
}
