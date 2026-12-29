import { useEffect, useState, type FormEvent } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { listAdminPromos, removeAdminPromo, saveAdminPromo, type AdminPromo } from "@/lib/pay/promo";
import { promoGift, type PromoKind } from "@/lib/pay/promo-core";

const KINDS: Record<PromoKind, { name: string; unit: string }> = {
  bonus: { name: "Процент к пополнению", unit: "Сколько процентов" },
  vubli: { name: "Вубли на кошелёк", unit: "Сколько вублей" },
  premium: { name: "Premium", unit: "Сколько дней" },
  connect: { name: "Connect", unit: "Сколько дней" },
};
type Draft = { code: string; kind: PromoKind; amount: string; title: string; maxUses: string; minRub: string; ends: string; freshOnly: boolean; enabled: boolean };
const blank = (): Draft => ({ code: "", kind: "bonus", amount: "20", title: "", maxUses: "", minRub: "0", ends: "", freshOnly: false, enabled: true });
const localTime = (at: number | null) => at === null ? "" : new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const fromRow = (row: AdminPromo): Draft => ({ code: row.code, kind: row.kind, amount: String(row.amount), title: row.title, maxUses: row.maxUses === null ? "" : String(row.maxUses), minRub: String(row.minRub), ends: localTime(row.endsAt), freshOnly: row.freshOnly, enabled: row.enabled });
function randomCode() {
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) => letters[byte % letters.length]).join("");
}
function stateOf(row: AdminPromo) {
  if (!row.enabled) return "выключен";
  if (row.endsAt !== null && row.endsAt <= Date.now()) return "срок вышел";
  if (row.maxUses !== null && row.uses >= row.maxUses) return "разобран";
  return "действует";
}

export function PromoAdmin() {
  const [rows, setRows] = useState<AdminPromo[] | null>(null);
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    listAdminPromos().then((next) => { if (live) { setRows(next); setFailed(""); } }, (error: unknown) => { if (live) setFailed(error instanceof Error ? error.message : "Не загрузилось"); });
    return () => { live = false; };
  }, [round]);
  const done = (next: AdminPromo[]) => { setRows(next); setOpen(null); };
  return (
    <div className="space-y-3">
      <h3 className="text-base font-medium">Промокоды</h3>
      <p className="text-sm text-muted">Код вводят в Кошельке и Магазине, на сайте и в приложении. Один аккаунт использует код один раз. Процент ждёт следующего пополнения и сгорает только после оплаты.</p>
      {failed ? <button type="button" className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={() => setRound((n) => n + 1)}>{failed}. Повторить</button> : null}
      {rows ? (open === "" ? <PromoForm start={blank()} fresh onDone={done} onClose={() => setOpen(null)} />
        : <button type="button" className="press min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg" onClick={() => setOpen("")}>Новый промокод</button>) : null}
      {rows?.length === 0 ? <p className="text-sm text-muted">Промокодов ещё нет.</p> : null}
      <ul className="space-y-2">
        {rows?.map((row) => (
          <li key={row.code}>
            {open === row.code ? <PromoForm start={fromRow(row)} used={row.uses > 0} onDone={done} onClose={() => setOpen(null)} /> : (
              <div className="flex items-center gap-2 rounded-2xl border border-line bg-elev p-3">
                <button type="button" className="press min-w-0 flex-1 text-left" onClick={() => setOpen(row.code)}>
                  <span className="block truncate font-mono text-sm font-semibold">{row.code}</span>
                  <span className="mt-0.5 block text-sm text-muted">{promoGift(row.kind, row.amount)}{row.minRub ? ` от ${row.minRub} ₽` : ""}, {stateOf(row)}</span>
                  <span className="mt-0.5 block text-xs text-faint">Использован {row.uses}{row.maxUses === null ? "" : ` из ${row.maxUses}`}{row.kind === "bonus" || row.kind === "vubli" ? `, выдано ${row.given.toLocaleString("ru-RU")} вуб.` : ""}{row.endsAt === null ? "" : `, до ${new Date(row.endsAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`}</span>
                  {row.title ? <span className="mt-0.5 block truncate text-xs text-faint">{row.title}</span> : null}
                </button>
                <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl border border-line" aria-label={`Скопировать ${row.code}`} onClick={() => { void navigator.clipboard.writeText(row.code).then(() => toast("Код скопирован"), () => toast.error("Не удалось скопировать")); }}><Copy className="size-4" /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PromoForm({ start, fresh = false, used = false, onDone, onClose }: { start: Draft; fresh?: boolean; used?: boolean; onDone: (rows: AdminPromo[]) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(start);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft((now) => ({ ...now, ...patch }));
  async function run(work: () => Promise<AdminPromo[]>, said: string) {
    if (busy) return;
    setBusy(true);
    try { const rows = await work(); toast(said); onDone(rows); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Не сохранилось"); }
    finally { setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const ends = draft.ends ? new Date(draft.ends).getTime() : null;
    void run(() => saveAdminPromo({ data: { ...draft, amount: Number(draft.amount), maxUses: draft.maxUses === "" ? null : Number(draft.maxUses), minRub: Number(draft.minRub || 0), endsAt: ends, fresh } }), fresh ? "Промокод создан" : "Промокод сохранён");
  }
  const label = "mt-2 block text-xs text-faint";
  return (
    <form className="rounded-2xl border border-line bg-elev p-3" onSubmit={submit}>
      <h4 className="text-sm font-medium">{fresh ? "Новый промокод" : start.code}</h4>
      {fresh ? <label className={label}>Код<span className="mt-1 flex gap-2"><input className="field min-w-0 flex-1 font-mono text-sm uppercase" required maxLength={24} value={draft.code} placeholder="NEWYEAR" onChange={(event) => set({ code: event.target.value })} /><button type="button" className="press min-h-11 shrink-0 rounded-xl border border-line px-3 text-sm" onClick={() => set({ code: randomCode() })}>Придумать</button></span></label> : null}
      <label className={label}>Что даёт<select className="field mt-1" disabled={used} value={draft.kind} onChange={(event) => set({ kind: event.target.value as PromoKind })}>{(Object.keys(KINDS) as PromoKind[]).map((kind) => <option key={kind} value={kind}>{KINDS[kind].name}</option>)}</select></label>
      <label className={label}>{KINDS[draft.kind].unit}<input className="field mt-1" type="number" required min={1} disabled={used} value={draft.amount} onChange={(event) => set({ amount: event.target.value })} /></label>
      {used ? <p className="mt-1 text-xs text-faint">Кодом уже пользовались, поэтому подарок не меняется.</p> : null}
      {draft.kind === "bonus" ? <label className={label}>Пополнение от, ₽<input className="field mt-1" type="number" min={0} value={draft.minRub} onChange={(event) => set({ minRub: event.target.value })} /></label> : null}
      <label className={label}>Сколько человек, пусто: без предела<input className="field mt-1" type="number" min={1} value={draft.maxUses} onChange={(event) => set({ maxUses: event.target.value })} /></label>
      <label className={label}>Действует до, пусто: бессрочно<input className="field mt-1" type="datetime-local" value={draft.ends} onChange={(event) => set({ ends: event.target.value })} /></label>
      <label className={label}>Заметка для себя<input className="field mt-1" maxLength={80} value={draft.title} onChange={(event) => set({ title: event.target.value })} /></label>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.freshOnly} onChange={(event) => set({ freshOnly: event.target.checked })} />Только аккаунтам младше недели</label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} onChange={(event) => set({ enabled: event.target.checked })} />Включён</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="press min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40">Сохранить</button>
        <button type="button" className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={onClose}>Закрыть</button>
        {!fresh && !used ? <button type="button" disabled={busy} className="press min-h-11 rounded-xl border border-line px-4 text-sm text-danger disabled:opacity-40" onClick={() => { if (window.confirm(`Удалить промокод ${start.code}?`)) void run(() => removeAdminPromo({ data: start.code }), "Промокод удалён"); }}>Удалить</button> : null}
      </div>
    </form>
  );
}
