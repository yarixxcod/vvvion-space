import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CircleCheck, ExternalLink, Monitor, Smartphone } from "lucide-react";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { getBearerToken } from "@/lib/auth/client";
import { adminDate } from "@/lib/admin-date";

type Source = "github" | "live" | "builtin";
type App = {
  platform: "android" | "windows" | "linux"; repo: string; checkedAt: number | null; error: string | null;
  current: { source: Source; version: string; code?: number; size: number; notes: string } | null;
  github: { version: string; tag: string; publishedAt: string; page: string; sha256: string; force: boolean } | null;
};
type Info = { token: boolean; apps: App[] };

const NAMES: Record<App["platform"], string> = { android: "Android", windows: "Windows", linux: "Linux" };
const SOURCES: Record<Source, string> = { github: "GitHub", live: "прежняя загрузка на сайт", builtin: "встроена в сайт" };

/** Read-only: the site takes the apps from GitHub releases by itself. */
export function AppReleaseCard() {
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const bearer = getBearerToken();
      const response = await fetch("/api/app-release", { headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, signal: AbortSignal.timeout(40_000) });
      if (!response.ok) throw new Error(String(response.status));
      setInfo((await response.json()) as Info);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (failed) return <SectionUnavailable retry={() => void load()} />;
  if (!info) return <PageLoader />;
  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm text-muted">Сайт сам смотрит релизы на GitHub каждые 10 минут, проверяет файл и отдаёт его телефонам и компьютерам. Чтобы выпустить обновление, опубликуйте релиз в репозитории.</p>
      {info.token ? null : <p role="status" className="rounded-2xl bg-danger/10 p-3 text-sm">На сервере нет ключа GitHub. Репозитории закрытые, поэтому без ключа <code>GITHUB_RELEASES_TOKEN</code> сайт их не видит и отдаёт прежние файлы.</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{info.apps.map((app) => <AppCard key={app.platform} app={app} />)}</div>
    </div>
  );
}

function AppCard({ app }: { app: App }) {
  const Icon = app.platform === "android" ? Smartphone : Monitor;
  const ok = app.current?.source === "github" && !app.error;
  const rows: [string, string][] = [
    ["Откуда", app.current ? SOURCES[app.current.source] : "—"],
    ["Размер", app.current ? sizeLabel(app.current.size) : "—"],
    ...(app.current?.code ? [["Номер сборки", String(app.current.code)] as [string, string]] : []),
    ["Релиз на GitHub", app.github ? `${app.github.version} · ${adminDate(app.github.publishedAt)}` : "не прочитан"],
    ["Обновление", app.github?.force ? "обязательное" : "по желанию"],
    ["Последняя проверка", app.checkedAt ? adminDate(new Date(app.checkedAt).toISOString()) : "ещё не было"],
  ];
  return (
    <section className="rounded-3xl border border-line bg-elev p-4" aria-label={NAMES[app.platform]}>
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-accent/12 text-accent"><Icon className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1"><h3 className="text-sm text-muted">{NAMES[app.platform]}</h3><p className="font-serif text-2xl leading-tight">{app.current?.version ?? "Нет файла"}</p></div>
        <span className="flex items-center gap-1.5 text-xs font-semibold">{ok ? <CircleCheck className="size-4 text-ok" aria-hidden /> : <CircleAlert className="size-4 text-danger" aria-hidden />}{ok ? "Работает" : "Нужно внимание"}</span>
      </div>
      {app.error ? <p className="mt-3 rounded-2xl bg-danger/10 p-3 text-sm">{app.error}</p> : null}
      <dl className="mt-3 text-sm">{rows.map(([name, value]) => <div key={name} className="flex justify-between gap-4 border-t border-line py-2"><dt className="text-muted">{name}</dt><dd className="text-right tabular-nums">{value}</dd></div>)}</dl>
      {app.github ? <p className="border-t border-line pt-2 text-xs text-muted">SHA-256 <span className="font-mono break-all">{app.github.sha256}</span></p> : null}
      {app.current?.notes ? <details className="mt-2 text-sm"><summary className="min-h-9 cursor-pointer py-1.5 text-muted">Что нового</summary><p className="whitespace-pre-line">{app.current.notes}</p></details> : null}
      <a className="press mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm" href={`https://github.com/${app.repo}/releases`} target="_blank" rel="noreferrer">Релизы на GitHub<ExternalLink className="size-4" aria-hidden /></a>
    </section>
  );
}
