import { localizeKnownUiError } from "@/lib/public-ui-error";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { pushBackLayer } from "@/lib/app-back";
import { useEffect, useState, useRef } from "react";
import { Download, LoaderCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { characterCount, uiLocale } from "@/lib/ui-format";
import { BackButton } from "./back-button";
import { Markdown } from "./markdown";
import { readDocument, saveDocument } from "@/lib/files/documents.fn";
import { documentKind } from "@/lib/files/document-kind";
import { readDocx, writeDocx, type WordDocument } from "@/lib/files/docx";
const decode = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const encode = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
export function DocumentEditor({
  storage,
  file,
  onClose,
  onSaved,
}: {
  storage: "disk" | "mega";
  file: { id: string; name: string };
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const lang = useLang();
  const tx = useTx();
  const [loaded, setLoaded] = useState<{
    version: string;
    raw: Uint8Array;
    word?: WordDocument;
  } | null>(null);
  const [text, setText] = useState(""),
    [paragraphs, setParagraphs] = useState<string[]>([]),
    [dirty, setDirty] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(false);
  const state = useRef({ dirty, saving });
  state.current = { dirty, saving };
  useEffect(() => {
    let dead = false;
    void readDocument({ data: { storage, id: file.id } })
      .then((result) => {
        if (dead) return;
        const raw = decode(result.data);
        if (documentKind(file.name) === "docx") {
          const word = readDocx(raw);
          setParagraphs(word.text);
          setLoaded({ version: result.version, raw, word });
        } else {
          try {
            setText(new TextDecoder("utf-8", { fatal: true }).decode(raw));
          } catch {
            throw new Error("Текст не в UTF-8. Сохраните копию в UTF-8 и загрузите заново.");
          }
          setLoaded({ version: result.version, raw });
        }
      })
      .catch((err) => {
        if (!dead) setError(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Файл не открылся", en: "Could not open the file", kk: "Файлды ашу мүмкін болмады" }));
      });
    return () => {
      dead = true;
    };
  }, [storage, file.id, file.name]);
  const close = () => {
    if (state.current.saving) return;
    if (state.current.dirty && !window.confirm(txNow({ ru: "Закрыть без сохранения изменений?", en: "Close without saving changes?", kk: "Өзгерістерді сақтамай жабасыз ба?" }))) return;
    onClose();
  };
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (state.current.dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, []);
  useEffect(() => pushBackLayer(() => close()), []);
  const bytes = () =>
    loaded?.word ? writeDocx(loaded.word, paragraphs) : new TextEncoder().encode(text);
  async function save() {
    if (!loaded || saving || !state.current.dirty) return;
    setSaving(true);
    setError("");
    try {
      const result = await saveDocument({
        data: { storage, id: file.id, version: loaded.version, data: encode(bytes()) },
      });
      state.current.dirty = false;
      setDirty(false);
      toast.success(
        result.backup
          ? txNow({ ru: "Сохранено. Предыдущая версия осталась в этой папке.", en: "Saved. The previous version remains in this folder.", kk: "Сақталды. Алдыңғы нұсқа осы қапшықта қалды." })
          : txNow({ ru: "Изменения сохранены", en: "Changes saved", kk: "Өзгерістер сақталды" }),
      );
      await Promise.resolve(onSaved()).catch(() =>
        toast(txNow({ ru: "Файл сохранён. Обновите список, если он ещё не изменился.", en: "The file was saved. Refresh the list if it has not updated.", kk: "Файл сақталды. Тізім өзгермесе, оны жаңартыңыз." })),
      );
      onClose();
    } catch (err) {
      setError(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Не удалось сохранить", en: "Could not save changes", kk: "Өзгерістерді сақтау мүмкін болмады" }));
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function download() {
    try {
      const data = bytes();
      const url = URL.createObjectURL(new Blob([new Uint8Array(data).buffer]));
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Не удалось скачать", en: "Could not download the file", kk: "Файлды жүктеп алу мүмкін болмады" }));
    }
  }
  const paragraphCount = paragraphs.length.toLocaleString(uiLocale(lang));
  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-bg text-fg sm:inset-4 sm:rounded-3xl sm:border sm:border-line"
      role="dialog"
      aria-modal="true"
      aria-label={`${tx({ ru: "Редактор", en: "Editor", kk: "Өңдегіш" })}: ${file.name}`}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line p-3">
        <BackButton onClick={close} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} />
        <button
          type="button"
          onClick={close}
          className="hidden min-h-11 rounded-xl border border-line px-3 text-sm md:block"
        >
          {tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium">{file.name}</h2>
          <p className="text-xs text-muted">
            {dirty
              ? tx({ ru: "Есть несохранённые изменения", en: "Unsaved changes", kk: "Сақталмаған өзгерістер бар" })
              : loaded
                ? tx({ ru: "Все изменения сохранены", en: "All changes saved", kk: "Барлық өзгерістер сақталды" })
                : tx({ ru: "Открываем документ…", en: "Opening the document…", kk: "Құжат ашылуда…" })}
          </p>
        </div>
        <button
          type="button"
          aria-label={tx({ ru: "Скачать свою версию", en: "Download your version", kk: "Өз нұсқаңызды жүктеп алу" })}
          onClick={download}
          disabled={!loaded}
          className="press grid size-11 place-items-center rounded-xl border border-line disabled:opacity-40"
        >
          <Download className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!loaded || !dirty || saving}
          className="press flex min-h-11 items-center gap-2 rounded-xl bg-accent px-3 text-sm text-accent-fg disabled:opacity-40"
        >
          {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
          {saving ? tx({ ru: "Сохраняем…", en: "Saving…", kk: "Сақталуда…" }) : tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}
        </button>
      </header>
      {error ? (
        <p role="alert" className="m-3 rounded-xl border border-danger p-3 text-sm text-danger">
          <FriendlyErrorText error={error} />
        </p>
      ) : null}
      {storage === "mega" ? (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">
          {tx({ ru: "При сохранении прежняя версия останется рядом как резервная копия. Для неё нужно свободное место.", en: "Saving keeps a backup of the previous version in this folder. It requires free space.", kk: "Сақтағанда алдыңғы нұсқа осы қапшықта сақтық көшірме ретінде қалады. Оған бос орын қажет." })}
        </p>
      ) : null}
      {loaded?.word ? (
        <p className="px-4 py-2 text-xs text-muted">
          {tx({ ru: "Редактор текста абзацев DOCX. Структура, изображения и оформление остаются в документе. Сложные поля и вёрстку лучше менять в Word.", en: "Edit DOCX paragraph text without changing document structure, images or styling. Use Word for more complex fields and layout.", kk: "DOCX абзацтарының мәтінін өңдеңіз. Құрылым, суреттер және безендіру сақталады. Күрделі өрістер мен бет пішімін Word бағдарламасында өзгерткен дұрыс." })}
        </p>
      ) : null}
      {/\.(md|markdown)$/i.test(file.name) && loaded ? (
        <div className="flex gap-2 px-3 py-2">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={preview === value}
              onClick={() => setPreview(value)}
              className={`min-h-10 rounded-xl border px-4 text-sm ${preview === value ? "border-accent text-accent" : "border-line"}`}
            >
              {value ? tx({ ru: "Просмотр", en: "Preview", kk: "Алдын ала қарау" }) : tx({ ru: "Редактор", en: "Editor", kk: "Өңдегіш" })}
            </button>
          ))}
        </div>
      ) : null}
      {!loaded && !error ? (
        <div
          role="status"
          className="grid flex-1 place-content-center gap-3 text-center text-muted"
        >
          <LoaderCircle className="mx-auto size-6 animate-spin" />
          {tx({ ru: "Загружаем файл…", en: "Loading the file…", kk: "Файл жүктелуде…" })}
        </div>
      ) : loaded?.word ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
          <div className="mx-auto max-w-3xl space-y-2 rounded-2xl border border-line bg-elev p-4 sm:p-8">
            {paragraphs.map((part, index) => (
              <textarea
                key={index}
                aria-label={tx({ ru: `Абзац ${index + 1}`, en: `Paragraph ${index + 1}`, kk: `${index + 1}-абзац` })}
                value={part}
                disabled={saving}
                onChange={(event) => {
                  setParagraphs((rows) =>
                    rows.map((row, i) =>
                      i === index ? event.target.value.replace(/[\r\n]+/g, " ") : row,
                    ),
                  );
                  setDirty(true);
                }}
                rows={Math.min(12, Math.max(2, Math.ceil(part.length / 65)))}
                className="block w-full resize-y rounded-lg border border-transparent bg-transparent p-2 text-base leading-relaxed outline-none focus:border-accent"
              />
            ))}
            <button
              type="button"
              disabled={saving || paragraphs.length >= 2000}
              className="min-h-11 rounded-xl border border-line px-4 text-sm"
              onClick={() => {
                setParagraphs((rows) => [...rows, ""]);
                setDirty(true);
              }}
            >
              {tx({ ru: "Добавить абзац", en: "Add a paragraph", kk: "Абзац қосу" })}
            </button>
            <p className="text-xs text-faint">
              {tx({ ru: "Переносы внутри абзаца заменяются пробелом. Новый абзац добавляется ниже.", en: "Line breaks within a paragraph become spaces. Use the button below to add a new paragraph.", kk: "Абзац ішіндегі жол үзілістері бос орынға ауысады. Жаңа абзацты төмендегі батырмамен қосыңыз." })}
            </p>
          </div>
        </div>
      ) : loaded ? (
        preview ? (
          <div className="min-h-0 flex-1 overflow-auto p-4 sm:px-10">
            <Markdown text={text} />
          </div>
        ) : (
          <textarea
            aria-label={tx({ ru: "Содержимое файла", en: "File contents", kk: "Файл мазмұны" })}
            value={text}
            disabled={saving}
            onChange={(event) => {
              setText(event.target.value);
              setDirty(true);
            }}
            spellCheck={/\.(txt|md|markdown)$/i.test(file.name)}
            autoCapitalize="off"
            autoCorrect="off"
            className={`min-h-0 w-full flex-1 resize-none bg-bg p-4 text-base leading-relaxed text-fg outline-none sm:p-6 ${/\.(txt|md|markdown)$/i.test(file.name) ? "" : "font-mono"}`}
            style={{ tabSize: 2 }}
          />
        )
      ) : null}
      <footer className="shrink-0 border-t border-line px-4 py-2 pb-[max(.5rem,env(safe-area-inset-bottom))] text-xs text-muted">
        {loaded?.word
          ? tx({ ru: `Абзацев: ${paragraphCount}`, en: `Paragraphs: ${paragraphCount}`, kk: `Абзацтар: ${paragraphCount}` })
          : characterCount(text.length, lang)}
        {dirty ? tx({ ru: " · не сохранено", en: " · unsaved", kk: " · сақталмаған" }) : ""}
        <span className="hidden sm:inline">{tx({ ru: " · Ctrl / ⌘ + S — сохранить", en: " · Ctrl / ⌘ + S to save", kk: " · сақтау: Ctrl / ⌘ + S" })}</span>
      </footer>
    </div>
  );
}
