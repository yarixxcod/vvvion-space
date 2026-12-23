import { useEffect, useState } from "react";
import { toast } from "sonner";
import { listAdminVideoModels, removeVideoModel, saveVideoModel, type AdminVideoInput, type AdminVideoModel } from "@/lib/social/studio";

const BASE = { xai: "https://api.x.ai/v1", openai: "https://api.openai.com/v1" };
const blank = (): AdminVideoInput => ({ name: "", previousName: "", displayName: "", baseUrl: BASE.xai, apiKey: "", protocol: "xai", premiumOnly: true, dailyLimit: 3 });

export function StudioAdmin() {
  const [models, setModels] = useState<AdminVideoModel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    listAdminVideoModels().then((rows) => { if (live) setModels(rows); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [round]);
  return (
    <div className="space-y-3">
      <h3 className="text-base font-medium">Видео для Studio</h3>
      <p className="text-sm text-muted">Генерация платная у провайдера, поэтому по умолчанию модель доступна только с Premium и с суточным лимитом на человека. Для api.x.ai можно не вводить ключ: возьмётся ключ xAI сайта.</p>
      {failed ? <button type="button" className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={() => setRound((n) => n + 1)}>Не загрузилось. Повторить</button> : null}
      {models?.map((model) => (
        <VideoForm key={`${model.name}:${round}`} title={model.displayName} hasKey={model.hasKey} onRows={(rows) => { setModels(rows); setRound((n) => n + 1); }}
          start={{ name: model.name, previousName: model.name, displayName: model.displayName, baseUrl: model.baseUrl, apiKey: "", protocol: model.protocol, premiumOnly: model.premiumOnly, dailyLimit: model.dailyLimit }} />
      ))}
      {models ? <VideoForm key={`new:${round}`} title="Новая модель видео" start={blank()} onRows={(rows) => { setModels(rows); setRound((n) => n + 1); }} /> : null}
    </div>
  );
}

function VideoForm({ title, start, hasKey, onRows }: { title: string; start: AdminVideoInput; hasKey?: boolean; onRows: (rows: AdminVideoModel[]) => void }) {
  const [draft, setDraft] = useState(start);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<AdminVideoInput>) => setDraft((current) => ({ ...current, ...patch }));
  async function run(action: () => Promise<AdminVideoModel[]>, done: string) {
    if (busy) return;
    setBusy(true);
    try {
      const rows = await action();
      toast(done);
      onRows(rows);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить");
    } finally { setBusy(false); }
  }
  const label = "mt-2 block text-xs text-faint";
  return (
    <form className="rounded-2xl border border-line bg-elev p-3" onSubmit={(event) => { event.preventDefault(); void run(() => saveVideoModel({ data: draft }), "Модель сохранена"); }}>
      <h4 className="text-sm font-medium">{title}</h4>
      <label className={label}>Формат API
        <select className="field mt-1" value={draft.protocol} onChange={(event) => {
          const protocol = event.target.value === "openai" ? "openai" : "xai";
          set({ protocol, baseUrl: draft.baseUrl === BASE[draft.protocol] ? BASE[protocol] : draft.baseUrl });
        }}>
          <option value="xai">xAI: /videos/generations</option>
          <option value="openai">OpenAI-совместимый: /videos</option>
        </select>
      </label>
      <label className={label}>Модель<input className="field mt-1 font-mono text-sm" required maxLength={80} value={draft.name} placeholder="grok-imagine-video" onChange={(event) => set({ name: event.target.value })} /></label>
      <label className={label}>Название в списке<input className="field mt-1" maxLength={48} value={draft.displayName} placeholder="Grok Imagine Video" onChange={(event) => set({ displayName: event.target.value })} /></label>
      <label className={label}>Эндпойнт<input className="field mt-1 font-mono text-sm" type="url" maxLength={300} value={draft.baseUrl} onChange={(event) => set({ baseUrl: event.target.value })} /></label>
      <label className={label}>Ключ<input className="field mt-1 font-mono text-sm" type="password" autoComplete="off" maxLength={400} value={draft.apiKey} placeholder={hasKey ? "Сохранён. Введите новый, чтобы заменить" : ""} onChange={(event) => set({ apiKey: event.target.value })} /></label>
      <label className={label}>Видео в сутки на человека<input className="field mt-1" type="number" required min={1} max={100} value={draft.dailyLimit} onChange={(event) => set({ dailyLimit: event.target.valueAsNumber || 0 })} /></label>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.premiumOnly} onChange={(event) => set({ premiumOnly: event.target.checked })} />Только с VVVion Premium</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="press min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40">Сохранить</button>
        {start.previousName ? <button type="button" disabled={busy} className="press min-h-11 rounded-xl border border-line px-4 text-sm text-danger disabled:opacity-40"
          onClick={() => { if (window.confirm(`Удалить модель ${title}?`)) void run(() => removeVideoModel({ data: start.previousName }), "Модель удалена"); }}>Удалить</button> : null}
      </div>
    </form>
  );
}
