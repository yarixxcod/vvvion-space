import { localizeKnownUiError } from "@/lib/public-ui-error";
import { readUiLang, useTx } from "@/lib/lang";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getMyHandle, setMyHandle } from "@/lib/social/handles";

export function HandleCard() {
  const tx = useTx();
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getMyHandle()
      .then((card) => setHandle(card.handle ?? ""))
      .catch(() => undefined);
  }, []);

  return (
    <form
      className="mt-3 space-y-2 rounded-3xl border border-line bg-elev p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void setMyHandle({ data: { handle } })
          .then((card) => {
            setHandle(card.handle ?? "");
            toast(card.handle ? tx({ ru: `Теперь вы @${card.handle}`, en: `Your username is now @${card.handle}`, kk: `Жаңа пайдаланушы атыңыз: @${card.handle}` }) : tx({ ru: "Юзернейм снят", en: "Username removed", kk: "Пайдаланушы аты өшірілді" }));
          })
          .catch((err: unknown) => toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Не сохранилось", en: "Could not save the username", kk: "Пайдаланушы атын сақтау мүмкін болмады" })))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-sm font-medium">{tx({ ru: "Юзернейм", en: "Username", kk: "Пайдаланушы аты" })}</p>
      <p className="text-xs text-faint">{tx({ ru: "По нему присылают подарки. Латиница, от 3 знаков, с буквы.", en: "People use this to send you gifts. Use at least 3 characters and start with a Latin letter.", kk: "Бұл ат арқылы сыйлық жібереді. Кемінде 3 таңба, латын әрпінен басталады." })}</p>
      <label className="block text-xs text-faint">
        @username
        <input
          className="field mt-1"
          value={handle}
          maxLength={20}
          placeholder="username"
          onChange={(event) => setHandle(event.target.value.toLowerCase().replace(/^@/, ""))}
        />
      </label>
      <button type="submit" disabled={busy} className="press h-11 w-full rounded-2xl border border-line px-3 text-sm disabled:opacity-40">
        {tx({ ru: "Сохранить юзернейм", en: "Save username", kk: "Пайдаланушы атын сақтау" })}
      </button>
    </form>
  );
}
