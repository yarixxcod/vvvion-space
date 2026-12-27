import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link2, X } from "lucide-react";
import { toast } from "sonner";
import { Spinner } from "@/components/yaronetic/spinner";
import { useTx } from "@/lib/lang";
import { megaUrlJobs, startMegaUrl, stopMegaUrl } from "@/lib/social/mega-url";
import type { MegaUrlJob } from "@/lib/social/mega-url-core";

const megabytes = (bytes: number) => (bytes / 1_048_576).toFixed(bytes < 10_485_760 ? 1 : 0);

/** Administrators only: the site downloads a file by its link straight to the Megadisk. */
export function MegaUrlImport({ folder, ready, onDone }: { folder: string | null; ready: boolean; onDone: () => void }) {
  const tx = useTx();
  const [jobs, setJobs] = useState<MegaUrlJob[] | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [doubt, setDoubt] = useState<{ host: string; trust: string[] } | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const running = jobs?.some((job) => job.state === "run") ?? false;

  useEffect(() => { megaUrlJobs().then(setJobs).catch(() => undefined); }, []);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      megaUrlJobs().then((next) => {
        setJobs((old) => {
          if (next?.some((job) => job.state === "ok" && old?.some((was) => was.id === job.id && was.state === "run"))) queueMicrotask(() => done.current());
          return next;
        });
      }).catch(() => undefined);
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [running]);

  if (!jobs) return null;
  async function start(trust: string[]) {
    if (busy || !url.trim()) return;
    setBusy(true);
    try {
      const answer = await startMegaUrl({ data: { url, folder, trust } });
      setJobs(answer.jobs);
      setDoubt(answer.certificate ? { host: answer.certificate, trust } : null);
      if (!answer.certificate) setUrl("");
    }
    catch (error) { toast.error(error instanceof Error && error.message ? error.message : tx({ ru: "Загрузка не началась", en: "The download did not start", kk: "Жүктеу басталмады" })); }
    setBusy(false);
  }
  return (
    <div className="mt-2">
      <form className="flex items-center gap-2" onSubmit={(event: FormEvent) => { event.preventDefault(); void start([]); }}>
        <input type="url" inputMode="url" value={url} onChange={(event) => { setUrl(event.target.value); setDoubt(null); }} maxLength={4000} placeholder="https://" className="field h-11 min-w-0 flex-1 rounded-xl text-sm"
          aria-label={tx({ ru: "Прямая ссылка на файл", en: "Direct link to a file", kk: "Файлға тікелей сілтеме" })} />
        <button type="submit" disabled={busy || !ready || !url.trim()} className="press inline-flex h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm disabled:opacity-40">
          {busy ? <Spinner className="size-4" /> : <Link2 className="size-4" aria-hidden />}{tx({ ru: "По ссылке", en: "From a link", kk: "Сілтемемен" })}
        </button>
      </form>
      {doubt ? <div role="alert" className="mt-2 rounded-2xl border border-line bg-bg p-3 text-sm">
        <p className="font-medium break-words">{tx({ ru: "Сертификат сайта не прошёл проверку", en: "The certificate of the site did not pass the check", kk: "Сайт сертификаты тексерістен өтпеді" })}: {doubt.host}</p>
        <p className="mt-1 text-muted">{tx({ ru: "Файл могли подменить по дороге. Качайте, только если доверяете этому сайту.", en: "The file could be replaced on the way. Download it only if you trust this site.", kk: "Файлды жолда ауыстырып қоюы мүмкін. Осы сайтқа сенсеңіз ғана жүктеңіз." })}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy || !ready} className="press h-11 rounded-xl bg-accent px-4 font-medium text-accent-fg disabled:opacity-40" onClick={() => void start([...doubt.trust, doubt.host])}>{tx({ ru: "Всё равно скачать", en: "Download anyway", kk: "Бәрібір жүктеу" })}</button>
          <button type="button" className="press h-11 rounded-xl border border-line px-4" onClick={() => setDoubt(null)}>{tx({ ru: "Отмена", en: "Cancel", kk: "Болдырмау" })}</button>
        </div>
      </div> : null}
      {jobs.length ? <ul className="mt-2 space-y-1.5" aria-live="polite">
        {jobs.map((job) => (
          <li key={job.id} className="flex items-center gap-2 rounded-xl border border-line bg-bg py-1 pr-1 pl-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate">{job.name}</span>
              {job.state === "run" ? <progress className="h-1.5 w-full accent-[var(--accent)]" max={job.size || 1} value={job.done} aria-label={job.name} /> : null}
              <span className={`block text-xs ${job.state === "error" ? "text-danger" : "text-faint"}`}>
                {job.state === "error" ? job.error : job.state === "ok" ? tx({ ru: "Готово", en: "Done", kk: "Дайын" }) : `${megabytes(job.done)} / ${megabytes(job.size)} ${tx({ ru: "МБ", en: "MB", kk: "МБ" })}`}
              </span>
            </span>
            <button type="button" className="press grid size-11 place-items-center text-muted" onClick={() => { stopMegaUrl({ data: { id: job.id } }).then(setJobs).catch(() => undefined); }}
              aria-label={`${job.state === "run" ? tx({ ru: "Отменить", en: "Cancel", kk: "Болдырмау" }) : tx({ ru: "Убрать", en: "Dismiss", kk: "Алып тастау" })}: ${job.name}`}><X className="size-4" aria-hidden /></button>
          </li>
        ))}
      </ul> : null}
    </div>
  );
}
