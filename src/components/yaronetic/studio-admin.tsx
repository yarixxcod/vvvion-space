import { useEffect, useState } from "react";
import { toast } from "sonner";
import { listAdminVideoModels, removeVideoModel, saveVideoModel, type AdminVideoInput, type AdminVideoModel } from "@/lib/social/studio";
import { PROTOCOL_NAMES, VIDEO_BASES, VIDEO_PROTOCOLS, videoCaps, type VideoProtocol } from "@/lib/social/studio-core";

/** Where the key comes from and how the model is named, in the words of the documents of each gateway. */
const HELP: Record<VideoProtocol, { model: string; key: string; note: string }> = {
  xai: { model: "grok-imagine-video-1.5", key: "Ключ из console.x.ai", note: "grok-imagine-video-1.5: до 15 секунд, 1080p, первый и последний кадр, образцы. grok-imagine-video: правка и продление готового видео." },
  openai: { model: "sora-2", key: "Ключ OpenAI или совместимого сервиса", note: "sora-2 и sora-2-pro: 4, 8, 12, 16 или 20 секунд, правка и продление своих видео." },
  ark: { model: "dreamina-seedance-2-5-260628", key: "ARK_API_KEY из консоли BytePlus ModelArk", note: "Seedance: до 30 секунд, звук, первый и последний кадр, образцы, правка и продление." },
  dashscope: { model: "wan3.0-video", key: "Ключ Alibaba Model Studio", note: "Адрес возьмите в своём рабочем пространстве: https://ИМЯ.ap-southeast-1.maas.aliyuncs.com/api/v1. Wan 3.0: от 2 до 30 секунд, звук, кадры, образцы." },
  minimax: { model: "MiniMax-H3", key: "Ключ platform.minimax.io", note: "Hailuo H3: 4–15 секунд, 768P и 2K, кадры и образцы." },
  kling: { model: "kling-2.6", key: "Ключ kling.ai для разработчиков", note: "Kling: 5 или 10 секунд, 720p и 1080p, звук, первый и последний кадр." },
  runway: { model: "gen4.5", key: "Ключ dev.runwayml.com", note: "Runway: от 2 до 10 секунд, 16:9 и 9:16." },
  fal: { model: "fal-ai/kling-video/v3/pro/text-to-video", key: "FAL_KEY из fal.ai", note: "Имя модели: путь со страницы модели на fal.ai. Для картинок укажите второй путь, image-to-video. Названия полей модели впишите в «Возможности»." },
  replicate: { model: "owner/model", key: "Токен replicate.com", note: "Официальные модели Replicate. Названия полей впишите в «Возможности»." },
  higgsfield: { model: "higgsfield-ai/dop/standard", key: "Пара ID:SECRET из Higgsfield", note: "Ключ вводится как ID, двоеточие, SECRET. Имя модели: путь из документации Higgsfield." },
};
const EXAMPLE = `{
  "seconds": [5, 10],
  "aspects": ["16:9", "9:16"],
  "resolutions": ["1080p"],
  "last": true,
  "audio": true,
  "fields": { "last": "tail_image_url", "durationText": true, "extra": { "cfg_scale": 0.5 } }
}`;
const blank = (): AdminVideoInput => ({ name: "", previousName: "", displayName: "", baseUrl: VIDEO_BASES.xai, apiKey: "", protocol: "xai", premiumOnly: true, dailyLimit: 3, imageModel: "", own: "", enabled: true });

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
      <h3 className="text-base font-medium">Video Studio</h3>
      <p className="text-sm text-muted">Видео платное у провайдера, поэтому по умолчанию модель доступна только с Premium и с суточным лимитом на человека. Для api.x.ai ключ можно не вводить: возьмётся ключ xAI сайта. Ключ хранится на сервере и больше нигде не показывается.</p>
      {failed ? <button type="button" className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={() => setRound((n) => n + 1)}>Не загрузилось. Повторить</button> : null}
      {models?.map((model) => (
        <VideoForm key={`${model.name}:${round}`} title={model.displayName} hasKey={model.hasKey} onRows={(rows) => { setModels(rows); setRound((n) => n + 1); }}
          start={{ name: model.name, previousName: model.name, displayName: model.displayName, baseUrl: model.baseUrl, apiKey: "", protocol: model.protocol, premiumOnly: model.premiumOnly, dailyLimit: model.dailyLimit, imageModel: model.imageModel, own: model.own, enabled: model.enabled }} />
      ))}
      {models ? <VideoForm key={`new:${round}`} title="Новая модель видео" start={blank()} onRows={(rows) => { setModels(rows); setRound((n) => n + 1); }} /> : null}
    </div>
  );
}

function VideoForm({ title, start, hasKey, onRows }: { title: string; start: AdminVideoInput; hasKey?: boolean; onRows: (rows: AdminVideoModel[]) => void }) {
  const [draft, setDraft] = useState(start);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<AdminVideoInput>) => setDraft((current) => ({ ...current, ...patch }));
  const caps = videoCaps({ name: draft.name || HELP[draft.protocol].model, protocol: draft.protocol });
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
  const can = [`${caps.seconds[0]}–${caps.seconds[caps.seconds.length - 1]} с`, caps.resolutions.join(", "), caps.last ? "последний кадр" : "", caps.refs ? `образцы до ${caps.refs}` : "", caps.audio ? "звук" : "", caps.edit ? "правка" : "", caps.extend ? "продление" : ""].filter(Boolean).join("; ");
  return (
    <details className="rounded-2xl border border-line bg-elev p-3" open={!start.previousName}>
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium"><span className="min-w-0 truncate">{title}</span>{start.previousName ? <span className="shrink-0 text-xs font-normal text-muted">{!start.enabled ? "выключена" : hasKey ? "ключ есть" : "без своего ключа"}</span> : null}</summary>
      <form onSubmit={(event) => { event.preventDefault(); void run(() => saveVideoModel({ data: draft }), "Модель сохранена"); }}>
        <label className={label}>Шлюз
          <select className="field mt-1" value={draft.protocol} onChange={(event) => {
            const protocol = VIDEO_PROTOCOLS.find((item) => item === event.target.value) ?? "xai";
            set({ protocol, baseUrl: draft.baseUrl === VIDEO_BASES[draft.protocol] ? VIDEO_BASES[protocol] : draft.baseUrl });
          }}>
            {VIDEO_PROTOCOLS.map((item) => <option key={item} value={item}>{PROTOCOL_NAMES[item]}</option>)}
          </select>
        </label>
        <p className="mt-1 text-xs leading-relaxed text-muted">{HELP[draft.protocol].note}</p>
        <label className={label}>Модель<input className="field mt-1 font-mono text-sm" required maxLength={120} value={draft.name} placeholder={HELP[draft.protocol].model} onChange={(event) => set({ name: event.target.value })} /></label>
        <p className="mt-1 text-xs text-faint">Умеет: {can}</p>
        {draft.protocol === "fal" || draft.protocol === "replicate" || draft.protocol === "higgsfield" ? <label className={label}>Модель для картинок, если у неё другое имя<input className="field mt-1 font-mono text-sm" maxLength={120} value={draft.imageModel} onChange={(event) => set({ imageModel: event.target.value })} /></label> : null}
        <label className={label}>Название в списке<input className="field mt-1" maxLength={48} value={draft.displayName} placeholder="Grok Imagine Video" onChange={(event) => set({ displayName: event.target.value })} /></label>
        <label className={label}>Эндпойнт<input className="field mt-1 font-mono text-sm" type="url" maxLength={300} value={draft.baseUrl} onChange={(event) => set({ baseUrl: event.target.value })} /></label>
        <label className={label}>Ключ<input className="field mt-1 font-mono text-sm" type="password" autoComplete="off" maxLength={400} value={draft.apiKey} placeholder={hasKey ? "Сохранён. Введите новый, чтобы заменить" : HELP[draft.protocol].key} onChange={(event) => set({ apiKey: event.target.value })} /></label>
        <label className={label}>Видео в сутки на человека<input className="field mt-1" type="number" required min={1} max={100} value={draft.dailyLimit} onChange={(event) => set({ dailyLimit: event.target.valueAsNumber || 0 })} /></label>
        <details className="mt-2"><summary className="min-h-11 cursor-pointer py-3 text-sm text-muted">Возможности модели, если сайт определил их неверно</summary>
          <textarea className="field min-h-40 font-mono text-xs" spellCheck={false} maxLength={4_000} value={draft.own} placeholder={EXAMPLE} aria-label="Возможности модели, JSON" onChange={(event) => set({ own: event.target.value })} /></details>
        <label className="mt-1 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.premiumOnly} onChange={(event) => set({ premiumOnly: event.target.checked })} />Только с VVVion Premium</label>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} onChange={(event) => set({ enabled: event.target.checked })} />Включена</label>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className="press min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40">Сохранить</button>
          {start.previousName ? <button type="button" disabled={busy} className="press min-h-11 rounded-xl border border-line px-4 text-sm text-danger disabled:opacity-40"
            onClick={() => { if (window.confirm(`Удалить модель ${title}?`)) void run(() => removeVideoModel({ data: start.previousName }), "Модель удалена"); }}>Удалить</button> : null}
        </div>
      </form>
    </details>
  );
}
