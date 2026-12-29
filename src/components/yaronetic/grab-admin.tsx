import { useEffect, useRef, useState } from "react";
import { Download, KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { readGrabAccess, saveGrabAccess, type GrabAccess } from "@/lib/social/grab-admin";
import { CLIP_NAMES, type ClipHost } from "@/lib/social/grab-url";

/** Sign-ins for the downloader: some networks show nothing to a server that has not signed in. */
export function GrabAdmin() {
  const [now, setNow] = useState<GrabAccess | null>(null);
  const [site, setSite] = useState<ClipHost>("youtube");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { void readGrabAccess().then(setNow, () => undefined); }, []);
  const save = (data: { site: ClipHost; cookies?: string; forAll?: boolean; drop?: boolean }, said: string) => {
    setBusy(true);
    void saveGrabAccess({ data }).then((next) => { setNow(next); toast.success(said); }, (error: unknown) => toast.error(error instanceof Error ? error.message : "Не сохранилось")).finally(() => setBusy(false));
  };
  return <section className="space-y-3 rounded-3xl border border-line bg-elev p-4" aria-label="Загрузчик">
    <h3 className="flex items-center gap-2 font-medium"><Download className="size-5 text-accent" aria-hidden />Загрузчик: вход в соцсети</h3>
    <p className="text-sm text-muted">ВКонтакте, Rutube, Одноклассники, Telegram, Pinterest и Instagram обычно открываются без входа. YouTube, TikTok, Facebook и Reddit часто не отдают файлы серверам без аккаунта. Для них можно добавить файл cookies.txt из браузера, где вы вошли в эту сеть.</p>
    <p className="text-sm text-muted">Возьмите отдельный аккаунт, не основной: сеть может его ограничить. Файл хранится зашифрованным, на сайте его не увидит никто.</p>
    {now?.sites.map((one) => <div key={one.site} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line px-3 py-2">
      <KeyRound className="size-4 text-accent" aria-hidden /><span className="min-w-0 flex-1 text-sm">{CLIP_NAMES[one.site]}<span className="block text-xs text-muted">{one.forAll ? "Работает для всех" : "Работает только для администраторов"}, добавлен {new Date(one.at).toLocaleDateString("ru-RU")}</span></span>
      <label className="flex min-h-11 items-center gap-2 text-xs text-muted"><input type="checkbox" checked={one.forAll} disabled={busy} onChange={(event) => save({ site: one.site, forAll: event.target.checked }, "Сохранено")} />Для всех</label>
      <button type="button" disabled={busy} className="press grid size-11 place-items-center rounded-xl text-danger" aria-label={`Удалить вход: ${CLIP_NAMES[one.site]}`} onClick={() => save({ site: one.site, drop: true }, "Вход удалён")}><Trash2 className="size-4" /></button>
    </div>)}
    {now?.sites.some((one) => one.forAll) ? <p className="text-xs text-muted">«Для всех» значит, что люди смогут скачать и то, что видно только этому аккаунту.</p> : null}
    <div className="flex flex-wrap gap-2">
      <select className="field min-h-11 max-w-48" aria-label="Сеть" value={site} onChange={(event) => setSite(event.target.value as ClipHost)}>{Object.entries(CLIP_NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      <button type="button" disabled={busy} className="press min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => file.current?.click()}>Выбрать cookies.txt</button>
      <input ref={file} type="file" accept=".txt,text/plain" hidden onChange={(event) => { const one = event.target.files?.[0]; event.target.value = ""; if (one) void one.text().then((cookies) => save({ site, cookies }, "Вход добавлен")); }} />
    </div>
  </section>;
}
