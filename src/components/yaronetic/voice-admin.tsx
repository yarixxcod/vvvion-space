import { useEffect, useState } from "react";
import { toast } from "sonner";
import { listVoiceEngines, saveVoiceEngine, type AdminVoiceEngine } from "@/lib/voice-admin";
import { ENGINE_NAMES, type VoiceEngine } from "@/lib/voice-engines";

const HELP: Record<VoiceEngine, { note: string; key: string; model?: string; base?: string; workspace?: boolean; voices?: boolean }> = {
  elevenlabs: { note: "Готовые голоса из вашей библиотеки и голос по образцу. Голос по образцу создаётся на один запрос и сразу удаляется.", key: "Ключ ElevenLabs", model: "eleven_multilingual_v2" },
  openai: { note: "Готовые голоса любого сервиса с адресом /audio/speech.", key: "Ключ", model: "gpt-4o-mini-tts", base: "https://api.openai.com/v1", voices: true },
  siliconflow: { note: "Голос по образцу без сохранения на стороне сервиса. Ключ берётся на siliconflow.com, платите там же по расходу.", key: "Ключ SiliconFlow", model: "FunAudioLLM/CosyVoice2-0.5B", base: "https://api.siliconflow.com/v1" },
  fish: { note: "Голос по образцу. У Fish Audio есть бесплатная модель s3-pro-free: нужен только ключ с fish.audio. Включайте, только если Fish Audio разрешил вам предлагать его на своём сайте.", key: "Ключ Fish Audio" },
  "qwen-cloud": { note: "Голос по образцу в облаке Alibaba, Сингапур.", key: "Ключ Alibaba Model Studio", workspace: true },
  qwen: { note: "Голос по образцу на своём сервере с видеокартой.", key: "Токен сервера, от 32 знаков", base: "https://ваш-сервер.example/" },
};

export function VoiceAdmin() {
  const [rows, setRows] = useState<AdminVoiceEngine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    listVoiceEngines().then((next) => { if (live) { setRows(next); setFailed(false); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [round]);
  return (
    <div className="space-y-3">
      <h3 className="text-base font-medium">Voice Studio</h3>
      <p className="text-sm text-muted">Ключи движков голоса. Голос, которым читаются ответы чата, настраивается отдельно, в «Служебных моделях», и тоже виден в Voice Studio.</p>
      {failed ? <button type="button" className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={() => setRound((n) => n + 1)}>Не загрузилось. Повторить</button> : null}
      {rows?.map((row) => <EngineForm key={`${row.id}:${round}`} row={row} onRows={(next) => { setRows(next); setRound((n) => n + 1); }} />)}
    </div>
  );
}

function EngineForm({ row, onRows }: { row: AdminVoiceEngine; onRows: (rows: AdminVoiceEngine[]) => void }) {
  const help = HELP[row.id];
  const [draft, setDraft] = useState({ id: row.id, enabled: row.enabled, apiKey: "", baseUrl: row.baseUrl, workspace: row.workspace, model: row.model, voices: row.voices });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof draft>) => setDraft((now) => ({ ...now, ...patch }));
  async function save() {
    if (busy) return;
    setBusy(true);
    try { const next = await saveVoiceEngine({ data: draft }); toast("Сохранено"); onRows(next); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Не сохранилось"); }
    finally { setBusy(false); }
  }
  const label = "mt-2 block text-xs text-faint";
  return (
    <details className="rounded-2xl border border-line bg-elev p-3">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium"><span>{ENGINE_NAMES[row.id]}</span><span className="text-xs font-normal text-muted">{row.enabled && row.hasKey ? "включён" : row.fromEnv ? "включён настройками сервера" : row.hasKey ? "ключ есть, выключен" : "нет ключа"}</span></summary>
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <p className="text-xs leading-relaxed text-muted">{help.note}</p>
        <label className={label}>Ключ<input className="field mt-1 font-mono text-sm" type="password" autoComplete="off" maxLength={400} value={draft.apiKey} placeholder={row.hasKey ? "Сохранён. Введите новый, чтобы заменить" : help.key} onChange={(event) => set({ apiKey: event.target.value })} /></label>
        {help.base ? <label className={label}>Адрес<input className="field mt-1 font-mono text-sm" type="url" maxLength={300} value={draft.baseUrl} placeholder={help.base} onChange={(event) => set({ baseUrl: event.target.value })} /></label> : null}
        {help.workspace ? <label className={label}>Рабочее пространство<input className="field mt-1 font-mono text-sm" maxLength={80} value={draft.workspace} onChange={(event) => set({ workspace: event.target.value })} /></label> : null}
        {help.model ? <label className={label}>Модель<input className="field mt-1 font-mono text-sm" maxLength={120} value={draft.model} placeholder={help.model} onChange={(event) => set({ model: event.target.value })} /></label> : null}
        {help.voices ? <label className={label}>Голоса через запятую, пусто: стандартные<input className="field mt-1 font-mono text-sm" maxLength={3_000} value={draft.voices} placeholder="alloy, coral, nova" onChange={(event) => set({ voices: event.target.value })} /></label> : null}
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} onChange={(event) => set({ enabled: event.target.checked })} />Включён</label>
        <button type="submit" disabled={busy} className="press mt-2 min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40">Сохранить</button>
      </form>
    </details>
  );
}
