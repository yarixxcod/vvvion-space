import { useEffect, useState, type FormEvent } from "react";
import { TicketPercent } from "lucide-react";
import { toast } from "sonner";
import { getWaitingPromo, redeemPromo, type WaitingPromo } from "@/lib/pay/promo";
import { haptic } from "@/lib/haptic";
import { useTx } from "@/lib/lang";
import { Spinner } from "./spinner";

/** The per cent that waits for the next top-up. Asked again whenever the wallet changes. */
export function useWaitingPromo() {
  const [promo, setPromo] = useState<WaitingPromo | null>(null);
  useEffect(() => {
    let live = true;
    const ask = () => { void getWaitingPromo().then((row) => { if (live) setPromo(row); }, () => undefined); };
    ask();
    window.addEventListener("vv-wallet-refresh", ask);
    return () => { live = false; window.removeEventListener("vv-wallet-refresh", ask); };
  }, []);
  return promo;
}

/** The field for a code: a promo code of an action or the code of a friend. */
export function PromoForm({ className = "", autoFocus = false, onDone }: { className?: string; autoFocus?: boolean; onDone?: () => void }) {
  const tx = useTx();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true);
    try {
      const result = await redeemPromo({ data: code });
      setCode("");
      haptic("success");
      toast.success(result.text);
      window.dispatchEvent(new Event("vv-wallet-refresh"));
      if (result.kind === "premium") window.dispatchEvent(new Event("vv-premium-refresh"));
      onDone?.();
    } catch (error) {
      haptic("error");
      toast.error(error instanceof Error ? error.message : tx({ ru: "Код не принят", en: "The code was not accepted", kk: "Код қабылданбады" }));
    } finally { setBusy(false); }
  }
  return (
    <form className={`flex gap-2 ${className}`} onSubmit={(event) => void send(event)}>
      <input autoFocus={autoFocus} className="field min-w-0 flex-1" value={code} maxLength={60} autoCapitalize="characters" autoComplete="off" spellCheck={false} enterKeyHint="done"
        aria-label={tx({ ru: "Код", en: "Code", kk: "Код" })} placeholder={tx({ ru: "Введите код", en: "Enter the code", kk: "Кодты енгізіңіз" })} onChange={(event) => setCode(event.target.value)} />
      <button type="submit" disabled={busy || !code.trim()} className="press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40">{busy ? <Spinner /> : null}{tx({ ru: "Применить", en: "Apply", kk: "Қолдану" })}</button>
    </form>
  );
}

/** One place for every code on a page of its own. */
export function PromoEntry({ className = "" }: { className?: string }) {
  const tx = useTx();
  const promo = useWaitingPromo();
  return (
    <section className={`rounded-3xl border border-line bg-elev p-4 ${className}`}>
      <h3 className="flex items-center gap-2 text-sm font-medium"><TicketPercent className="size-4 text-accent" aria-hidden />{tx({ ru: "Промокод или код друга", en: "Promo code or a friend’s code", kk: "Промокод немесе дос коды" })}</h3>
      <PromoForm className="mt-3" />
      {promo ? <PromoWaits promo={promo} className="mt-3" /> : null}
    </section>
  );
}

export function PromoWaits({ promo, className = "" }: { promo: WaitingPromo; className?: string }) {
  const tx = useTx();
  const from = promo.minRub > 0 ? tx({ ru: ` от ${promo.minRub} ₽`, en: ` from ${promo.minRub} ₽`, kk: ` ${promo.minRub} ₽ бастап` }) : "";
  return <p className={`rounded-xl bg-accent/12 px-3 py-2 text-sm ${className}`}><b className="font-semibold">{promo.code}</b>: {tx({ ru: `+${promo.amount} % к следующему пополнению`, en: `+${promo.amount}% on the next top-up`, kk: `келесі толықтыруға +${promo.amount} %` })}{from}</p>;
}
