import { useState } from "react";
import { ChevronLeft, ChevronRight, List, Share2 } from "lucide-react";
import { toast } from "sonner";
import { careerFace, PAGE_AT, pagesOpen, STAGES, stageOf, type Career, type Mood } from "@/lib/career/career";
import { useTx } from "@/lib/lang";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];

/** The story as a book: a chapter for every place and two notes of Vova in each. A note touched is felt by him on the scene. */
export function CareerBook({ state, onFeel, onTurn }: { state: Career; onFeel: (mood: Mood) => void; onTurn: () => void }) {
  const tx = useTx();
  const [at, setAt] = useState(state.stage - 1);
  const [list, setList] = useState(false);
  const known = (chapter: number) => chapter < state.stage || state.branches > 0;
  const go = (chapter: number) => { setAt(chapter); setList(false); onTurn(); };
  const share = async () => {
    const here = stageOf(state).name, text = tx({ ru: `Мой Вова дослужился до места «${here.ru}» во Fusion Catering. А кем станет ваш?`, en: `My Vova is a ${here.en} at Fusion Catering now. Who will yours become?`, kk: `Менің Вовам Fusion Catering-де «${here.kk}» болды. Сіздікі кім болады?` }), url = `${location.origin}/?place=play&view=play`;
    try { if (navigator.share) await navigator.share({ text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); toast.success(tx({ ru: "Скопировано", en: "Copied", kk: "Көшірілді" })); } } catch { /* the person changed their mind */ }
  };
  const chapter = STAGES[at]!, open = pagesOpen(state, at);
  const name = tx({ ru: "Сорок два шага", en: "Forty-Two Steps", kk: "Қырық екі қадам" });
  return (
    <div className="cr-book">
      <header>
        <button type="button" className="press" aria-expanded={list} aria-label={tx({ ru: "Оглавление", en: "Contents", kk: "Мазмұны" })} onClick={() => { setList(!list); onTurn(); }}><List aria-hidden /></button>
        <p>{name}<small>{tx({ ru: "Записки Вовы", en: "The notes of Vova", kk: "Вованың жазбалары" })}</small></p>
        <button type="button" className="press" aria-label={tx({ ru: "Рассказать о карьере", en: "Share the career", kk: "Мансаппен бөлісу" })} onClick={() => void share()}><Share2 aria-hidden /></button>
      </header>
      {list ? <ol className="cr-contents">{STAGES.map((one, chapter) => <li key={one.title.ru}><button type="button" disabled={!known(chapter)} aria-current={chapter === at || undefined} onClick={() => go(chapter)}><i>{ROMAN[chapter]}</i><span>{known(chapter) ? tx(one.title) : "…"}</span><small>{known(chapter) ? tx(one.name) : ""}</small></button></li>)}</ol>
        : <article key={at} className="cr-leaf">
          <div className="cr-plate" style={{ backgroundImage: `url(/career/r-${chapter.room}.webp)` }}><img src={careerFace(at + 1)} alt="" /></div>
          <p className="cr-number">{tx({ ru: "Глава", en: "Chapter", kk: "Тарау" })} {ROMAN[at]}</p>
          <h3>{tx(chapter.title)}</h3>
          <p className="cr-first">{tx(chapter.text)}</p>
          <p className="cr-stars" aria-hidden>⁂</p>
          {chapter.pages.map((page, one) => one < open
            ? <button key={page.ru} type="button" className="cr-jot" onClick={() => onFeel(page.mood)}>{tx(page)}</button>
            : <p key={page.ru} className="cr-jot" data-closed>{tx({ ru: `Запись появится, когда полоска дойдёт до ${PAGE_AT[one]! * 100}%`, en: `The note appears when the bar reaches ${PAGE_AT[one]! * 100}%`, kk: `Жазба жолақ ${PAGE_AT[one]! * 100}%-ға жеткенде шығады` })}</p>)}
        </article>}
      {list ? null : <footer>
        <button type="button" className="press" disabled={at === 0} aria-label={tx({ ru: "Предыдущая глава", en: "The chapter before", kk: "Алдыңғы тарау" })} onClick={() => go(at - 1)}><ChevronLeft aria-hidden /></button>
        <span>{at + 1} / {STAGES.length}</span>
        <button type="button" className="press" disabled={at + 1 >= STAGES.length || !known(at + 1)} aria-label={tx({ ru: "Следующая глава", en: "The next chapter", kk: "Келесі тарау" })} onClick={() => go(at + 1)}><ChevronRight aria-hidden /></button>
      </footer>}
    </div>
  );
}
