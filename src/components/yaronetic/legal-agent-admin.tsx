import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminActionDialog } from "@/components/yaronetic/admin-action-dialog";
import { adminDate } from "@/lib/admin-date";
import { LegalDocument } from "@/components/yaronetic/legal-document";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { useLang, useTx } from "@/lib/lang";
import { loadLegalDraft, previewLegalDraft, updateLegalDraft } from "@/lib/legal/documents";
import { bindAgentAccount, publishAgentAnnouncement, readAgentAdmin } from "@/lib/social/circle-agent";

function showError(error: unknown) {
  toast.error(error instanceof Error ? error.message : "Не удалось выполнить действие.");
}

export function LegalAdmin() {
  const tx = useTx();
  const lang = useLang();
  const [state, setState] = useState<Awaited<ReturnType<typeof loadLegalDraft>>>();
  const [busy, setBusy] = useState(false);
  const [publishAsk, setPublishAsk] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewLegalDraft>> | null>(null);
  const [failed, setFailed] = useState(false);
  function load() {
    setFailed(false);
    void loadLegalDraft().then(setState).catch(() => setFailed(true));
  }
  useEffect(load, []);
  const draft = state?.draft;
  if (!draft) return failed ? <SectionUnavailable network={false} retry={load} /> : <PageLoader compact />;
  const changed = preview && (
    preview.privacyHtml !== draft.privacyHtml.trim() || preview.termsHtml !== draft.termsHtml.trim()
  );
  async function checkDraft() {
    if (!draft || busy) return;
    setBusy(true);
    try { setPreview(await previewLegalDraft({ data: draft })); }
    catch (error) { showError(error); }
    finally { setBusy(false); }
  }
  async function save(publish: boolean) {
    if (!draft || busy) return;
    if (publish && !preview) return;
    setBusy(true);
    try {
      await updateLegalDraft({ data: { ...draft, publish } });
      setState(await loadLegalDraft());
      setPreview(null);
      toast.success(publish ? "Документы опубликованы" : "Черновики сохранены");
    } catch (error) { showError(error); }
    finally { setBusy(false); }
  }
  return (
    <section className="mt-4 space-y-3 rounded-2xl border border-line bg-elev p-4">
      <h2 className="font-medium">Документы регистрации</h2>
      <p className="text-sm text-muted">{state.published ? "Опубликовано " + (state.published.publishedAt ? adminDate(state.published.publishedAt, lang, true) : "") : "Статус — черновики. Заполните реквизиты и сверьте размещение, получателей и сроки хранения перед публикацией."}</p>
      {state.published ? <a href="/legal" className="text-sm text-accent underline">Опубликованная редакция</a> : null}
      <label className="block text-sm">
        Политика конфиденциальности · HTML
        <textarea className="field mt-1 h-48 w-full resize-y p-3 font-mono text-xs" disabled={busy} maxLength={60_000} value={draft.privacyHtml} onChange={(e) => { setPreview(null); setState({ ...state, draft: { ...draft, privacyHtml: e.target.value } }); }} />
      </label>
      <label className="block text-sm">
        Правила использования · HTML
        <textarea className="field mt-1 h-48 w-full resize-y p-3 font-mono text-xs" disabled={busy} maxLength={60_000} value={draft.termsHtml} onChange={(e) => { setPreview(null); setState({ ...state, draft: { ...draft, termsHtml: e.target.value } }); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="press rounded-xl border border-line px-3 py-2 text-sm" onClick={() => void save(false)}>Сохранить черновики</button>
        <button type="button" disabled={busy || !preview} className="press rounded-xl bg-accent px-3 py-2 text-sm text-accent-fg disabled:opacity-40" onClick={() => setPublishAsk(true)}>Опубликовать</button>
        <button type="button" className="press rounded-xl border border-line px-3 py-2 text-sm" disabled={busy} onClick={() => { if (preview) setPreview(null); else void checkDraft(); }}>{preview ? tx({ ru: "Скрыть предпросмотр", en: "Hide preview", kk: "Алдын ала көріністі жасыру" }) : tx({ ru: "Предпросмотр правок", en: "Preview current edits", kk: "Өзгерістерді алдын ала көру" })}</button>
      </div>
      {publishAsk ? <AdminActionDialog
        title={tx({ ru: "Опубликовать документы?", en: "Publish the documents?", kk: "Құжаттарды жариялау керек пе?" })}
        confirmLabel={tx({ ru: "Опубликовать", en: "Publish", kk: "Жариялау" })}
        onCancel={() => setPublishAsk(false)}
        onConfirm={() => { setPublishAsk(false); void save(true); }}
      >{tx({ ru: "Все пользователи увидят редакцию из предпросмотра.", en: "Everyone will see the version shown in the preview.", kk: "Барлық пайдаланушы алдын ала көрсетілген нұсқаны көреді." })}</AdminActionDialog> : null}
      {!preview ? <p className="text-xs text-muted">{tx({ ru: "Перед публикацией откройте предпросмотр текущих правок.", en: "Preview your current edits before publishing.", kk: "Жариялар алдында өзгерістерді алдын ала көріңіз." })}</p> : null}
      {preview ? (
        <div className="space-y-5 rounded-xl border border-line p-3">
          {changed ? <p role="status" className="rounded-lg bg-subtle p-2 text-sm">{tx({ ru: "При обработке разметка нормализована или исправлена. Публикация будет выглядеть как здесь.", en: "Some markup was normalized or repaired. This preview matches the published version.", kk: "Кейбір белгілеу қалыпқа келтірілді немесе түзетілді. Жарияланым осылай көрінеді." })}</p> : null}
          <LegalDocument html={preview.privacyHtml} />
          <LegalDocument html={preview.termsHtml} />
        </div>
      ) : null}
    </section>
  );
}

export function AgentAdmin() {
  const [state, setState] = useState<Awaited<ReturnType<typeof readAgentAdmin>>>();
  const [selected, setSelected] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  function load() {
    setFailed(false);
    void readAgentAdmin().then(setState).catch(() => setFailed(true));
  }
  useEffect(load, []);
  if (!state) return failed ? <SectionUnavailable network={false} retry={load} /> : <PageLoader compact />;
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try { await action(); }
    catch (error) { showError(error); }
    finally { setBusy(false); }
  }
  return (
    <section className="mt-4 space-y-3 rounded-2xl border border-line bg-elev p-4">
      <h2 className="font-medium">VVVion Agent</h2>
      {state && !state.agent ? (
        <>
          <p className="text-sm text-muted">Выберите существующий аккаунт по его почте. Сверьте её перед подключением.</p>
          <select aria-label="Аккаунт VVVion Agent" className="field w-full" value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">Выбрать аккаунт</option>
            {state.candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.email}</option>)}
          </select>
          <button type="button" disabled={!selected || busy} className="press rounded-xl border border-line px-3 py-2 text-sm disabled:opacity-40" onClick={() => void run(async () => {
            await bindAgentAccount({ data: selected });
            setState(await readAgentAdmin());
            toast.success("Аккаунт подключён");
          })}>Подключить</button>
        </>
      ) : null}
      {state?.agent ? (
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          if (!window.confirm("Отправить объявление всем участникам Круга?")) return;
          void run(async () => {
            await publishAgentAnnouncement({ data: { title, body } });
            setTitle("");
            setBody("");
            toast.success("Объявление опубликовано");
          });
        }}>
          <p className="text-sm text-muted">Объявление появится в чате VVVion Agent у всех участников.</p>
          <input className="field w-full" aria-label="Заголовок объявления" placeholder="Заголовок" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} required />
          <textarea className="field h-28 w-full resize-y p-3" aria-label="Текст объявления" placeholder="Текст объявления" value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} required />
          <button type="submit" disabled={busy || !title.trim() || !body.trim()} className="press rounded-xl bg-accent px-3 py-2 text-sm text-accent-fg disabled:opacity-40">Отправить всем</button>
        </form>
      ) : null}
    </section>
  );
}
