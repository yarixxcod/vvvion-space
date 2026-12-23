import { useState } from "react";
import { toast } from "sonner";
import { uploadDiskDocument } from "@/lib/files/documents.fn";
import { getDisk, makeDiskFolder } from "@/lib/social/disk.fn";
import { useTx } from "@/lib/lang";
import { FileTile } from "@/components/yaronetic/file-tile";
import { DOCUMENT_MAX, documentKind, isSiteAsset } from "@/lib/files/document-kind";
export function DiskImports({
  folder,
  onSaved,
}: {
  folder: string | null;
  onSaved: () => Promise<void>;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState<{ file: File; ratio: number; label: string } | null>(null);
  async function upload(files: File[], directory: boolean) {
    if (!files.length || busy) return;
    setBusy(true);
    let done = 0;
    try {
      if (files.length > 100) throw new Error(tx({ ru: "За один раз можно загрузить до 100 файлов", en: "Upload up to 100 files at a time", kk: "Бір ретте 100 файлға дейін жүктеуге болады" }));
      for (const file of files)
        if (file.size > DOCUMENT_MAX || !(documentKind(file.name) || isSiteAsset(file.name)))
          throw new Error(tx({ ru: `«${file.name}» не подходит: нужны картинки, документы или файлы сайта до 3 МБ. Остальное загружайте на Мегадиск.`, en: `“${file.name}” doesn’t fit: use pictures, documents or website files up to 3 MB. Upload anything else to Megadisk.`, kk: `«${file.name}» жарамайды: 3 МБ-қа дейінгі сурет, құжат немесе сайт файлы керек. Қалғанын Мегадискіге жүктеңіз.` }));
      let destination = folder;
      if (directory) {
        const paths = files.map((file) => file.webkitRelativePath.split("/"));
        if (paths.some((path) => path.length !== 2))
          throw new Error(
            tx({ ru: "Диск поддерживает один уровень папок. Для вложенных используйте Мегадиск.", en: "Disk supports one level of folders. Use Megadisk for nested ones.", kk: "Диск бір деңгейлі қалтаны қолдайды. Кірістірілгендері үшін Мегадискіні пайдаланыңыз." }),
          );
        const name = paths[0][0];
        const before = await getDisk();
        const label = before.folders.some((item) => item.name === name)
          ? `${name.slice(0, 55)} ${Date.now().toString(36)}`
          : name;
        const next = await makeDiskFolder({ data: label });
        destination = next.folders.find((item) => item.name === label)?.id ?? null;
        if (!destination) throw new Error(tx({ ru: "Папка не создалась", en: "The folder was not created", kk: "Қалта жасалмады" }));
      }
      for (const file of files) {
        setProgress({ file, ratio: done / files.length, label: `${done + 1} / ${files.length}` });
        const bytes = new Uint8Array(await file.arrayBuffer());
        let data = "";
        for (let at = 0; at < bytes.length; at += 8192)
          data += String.fromCharCode(...bytes.subarray(at, at + 8192));
        await uploadDiskDocument({
          data: { name: file.name, data: btoa(data), folder: destination },
        });
        done++;
      }
      toast.success(tx({ ru: `Загружено файлов: ${done}`, en: `Files uploaded: ${done}`, kk: `Жүктелген файлдар: ${done}` }));
    } catch (err) {
      toast.error(
        `${err instanceof Error ? err.message : tx({ ru: "Не удалось загрузить", en: "Upload failed", kk: "Жүктеу мүмкін болмады" })}${done ? tx({ ru: ` Уже сохранено: ${done}.`, en: ` Already saved: ${done}.`, kk: ` Сақталғаны: ${done}.` }) : ""}`,
      );
    } finally {
      await onSaved().catch(() => undefined);
      setBusy(false);
      setProgress(null);
    }
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {[false, true].map((directory) => (
        <label
          key={String(directory)}
          className={`press inline-flex min-h-11 items-center rounded-xl border border-line px-3 text-sm ${busy ? "opacity-50" : "cursor-pointer"}`}
        >
          {directory ? tx({ ru: "Загрузить папку", en: "Upload folder", kk: "Қалтаны жүктеу" }) : tx({ ru: "Загрузить файлы", en: "Upload files", kk: "Файлдарды жүктеу" })}
          <input
            type="file"
            multiple
            disabled={busy}
            className="hidden"
            {...(directory ? { webkitdirectory: "", directory: "" } : {})}
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              void upload(files, directory);
            }}
          />
        </label>
      ))}
      {progress ? (
        <div className="flex w-full items-center gap-3">
          <FileTile name={progress.file.name} size={progress.file.size} file={progress.file} progress={progress.ratio} />
          <p role="status" className="text-sm text-muted tabular-nums">{tx({ ru: "Загружаем", en: "Uploading", kk: "Жүктелуде" })} {progress.label}</p>
        </div>
      ) : (
        <p className="w-full text-xs text-muted">
          {tx({ ru: "Картинки, документы и файлы сайта до 3 МБ. Большие файлы — на Мегадиск.", en: "Pictures, documents and website files up to 3 MB. Larger files go to Megadisk.", kk: "3 МБ-қа дейінгі суреттер, құжаттар және сайт файлдары. Үлкен файлдар — Мегадискіге." })}
        </p>
      )}
    </div>
  );
}
