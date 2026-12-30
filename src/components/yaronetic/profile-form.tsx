import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth/client";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { countryList } from "@/lib/places/country-name";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { getMyHandle, setMyHandle } from "@/lib/social/handles";
import { getProfileFacts, saveProfileFacts, searchPlaceCities } from "@/lib/social/profile-facts";
import "./profile-form.css";

type Facts = { country: string; city: string; birth: string };
type CityHit = { id: string; name: string; region: string };

export function Caps({ children }: { children: ReactNode }) {
  return <h3 className="pe-caps">{children}</h3>;
}

/** Everything others see, saved by one button in the head of the sheet: only what has changed goes to the server. */
export function ProfileForm({ id, name, onBusy, onName, onSaved }: { id: string; name: string; onBusy: (busy: boolean) => void; onName: (name: string) => void; onSaved: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const countries = useMemo(() => countryList(lang), [lang]);
  const [draft, setDraft] = useState({ name, handle: "", country: "", city: "", birth: "" });
  // Null until the server has answered: a field that never loaded must not be written over with an empty one.
  const [handle, setHandle] = useState<string | null>(null);
  const [facts, setFacts] = useState<Facts | null>(null);
  const kept = useRef(name);
  const saving = useRef(false);
  const put = (next: Partial<typeof draft>) => setDraft((now) => ({ ...now, ...next }));
  useEffect(() => {
    void getMyHandle().then((card) => {
      const next = card.handle ?? "";
      setHandle(next);
      setDraft((now) => ({ ...now, handle: next }));
    }, () => undefined);
    void getProfileFacts().then((row) => {
      const next = { country: row.country, city: row.city, birth: row.birthDate };
      setFacts(next);
      setDraft((now) => ({ ...now, ...next }));
    }, () => undefined);
  }, []);

  async function save() {
    if (saving.current) return;
    const next = draft.name.trim().slice(0, 48);
    if (!next) {
      toast.error(tx({ ru: "Напишите имя", en: "Enter a name", kk: "Атыңызды жазыңыз" }));
      return;
    }
    saving.current = true;
    onBusy(true);
    try {
      if (next !== kept.current) {
        const { error } = await authClient.updateUser({ name: next });
        if (error) throw new Error(error.message);
        kept.current = next;
        onName(next);
      }
      if (handle !== null && draft.handle !== handle) setHandle((await setMyHandle({ data: { handle: draft.handle } })).handle ?? "");
      const city = draft.city.trim();
      if (facts && (draft.country !== facts.country || city !== facts.city || draft.birth !== facts.birth)) {
        await saveProfileFacts({ data: { country: draft.country, city, birthDate: draft.birth } });
        setFacts({ country: draft.country, city, birth: draft.birth });
      }
      window.dispatchEvent(new Event("vvvion-achievements"));
      window.dispatchEvent(new Event("vv-profile-saved"));
      toast(tx({ ru: "Профиль сохранён", en: "Profile saved", kk: "Профиль сақталды" }));
      onSaved();
    } catch (error) {
      toast.error(localizeKnownUiError(error, readUiLang()) ?? txNow({ ru: "Не удалось сохранить", en: "Could not save", kk: "Сақтау мүмкін болмады" }));
    } finally {
      saving.current = false;
      onBusy(false);
    }
  }

  const iso = countries.find((row) => row.kept === draft.country)?.iso;
  return (
    <form id={id} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <Caps>{tx({ ru: "Публичный профиль", en: "Public profile", kk: "Жария профиль" })}</Caps>
      <div className="pe-group">
        <label className="pe-row"><span className="pe-name">{tx({ ru: "Имя", en: "Name", kk: "Аты" })}</span>
          <input value={draft.name} maxLength={48} autoComplete="nickname" onChange={(event) => put({ name: event.target.value })} />
        </label>
        <label className="pe-row"><span className="pe-name">{tx({ ru: "Юзернейм", en: "Username", kk: "Пайдаланушы аты" })}</span>
          <span className="pe-at">@<input value={draft.handle} disabled={handle === null} maxLength={20} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={(event) => put({ handle: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })} /></span>
          <small>{tx({ ru: "По нему присылают подарки. От 3 знаков, первая — буква", en: "Gifts are sent to it. At least 3 characters, a letter first", kk: "Сыйлық осыған жіберіледі. Кемінде 3 таңба, біріншісі әріп" })}</small>
        </label>
      </div>
      <Caps>{tx({ ru: "О себе", en: "About you", kk: "Өзіңіз туралы" })}</Caps>
      <div className="pe-group">
        <label className="pe-row"><span className="pe-name">{tx({ ru: "Страна", en: "Country", kk: "Ел" })}</span>
          <select value={draft.country} disabled={!facts} onChange={(event) => put({ country: event.target.value, city: "" })}>
            <option value="">{tx({ ru: "Не указана", en: "Not set", kk: "Көрсетілмеген" })}</option>
            {draft.country && !iso ? <option value={draft.country}>{draft.country}</option> : null}
            {countries.map((row) => <option key={row.iso} value={row.kept}>{row.shown}</option>)}
          </select>
        </label>
        <CityRow value={draft.city} iso={iso} disabled={!facts} onChange={(city) => put({ city })} />
        <label className="pe-row"><span className="pe-name">{tx({ ru: "Дата рождения", en: "Date of birth", kk: "Туған күні" })}</span>
          <input type="date" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} autoComplete="bday" disabled={!facts} value={draft.birth} onChange={(event) => put({ birth: event.target.value })} />
        </label>
      </div>
    </form>
  );
}

function CityRow({ value, iso, disabled, onChange }: { value: string; iso?: string; disabled: boolean; onChange: (city: string) => void }) {
  const tx = useTx();
  const [asked, setAsked] = useState("");
  const [found, setFound] = useState<CityHit[]>([]);
  useEffect(() => {
    const query = asked.trim();
    setFound([]);
    if (!iso || query.length < 2) return;
    let dead = false;
    const timer = window.setTimeout(() => {
      void searchPlaceCities({ data: { iso, query } }).then((rows) => { if (!dead) setFound(rows.slice(0, 5)); }, () => undefined);
    }, 250);
    return () => {
      dead = true;
      window.clearTimeout(timer);
    };
  }, [asked, iso]);
  return (
    <div className="pe-row">
      <label><span className="pe-name">{tx({ ru: "Город", en: "City", kk: "Қала" })}</span>
        <input value={value} disabled={disabled} maxLength={48} autoComplete="off" placeholder={iso ? tx({ ru: "Начните вводить", en: "Start typing", kk: "Тере бастаңыз" }) : tx({ ru: "Сначала выберите страну", en: "Choose a country first", kk: "Алдымен елді таңдаңыз" })}
          onChange={(event) => { onChange(event.target.value); setAsked(event.target.value); }} />
      </label>
      {found.length ? <ul className="pe-found">{found.map((row) => <li key={row.id}><button type="button" onClick={() => { onChange(row.name); setAsked(""); }}>{row.name}{row.region ? <small>{row.region}</small> : null}</button></li>)}</ul> : null}
    </div>
  );
}
