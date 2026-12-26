import { useCallback, useState } from "react";
import { Database, ShieldCheck, TriangleAlert } from "lucide-react";
import { MailCodeDialog } from "@/components/yaronetic/mail-code-dialog";
import { backupDbCopy, backupDbLook, backupSendCode } from "@/lib/backup/api";
import type { DbLook } from "@/lib/backup/db-copy";
import { useTx } from "@/lib/lang";

const size = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} ГБ` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} МБ`;

/** A copy of the site's database in another PostgreSQL: paste a link, look at both sides, confirm by mail. */
export function DbCopyCard({ busy, onStarted }: { busy: boolean; onStarted: (id: string) => void }) {
  const tx = useTx();
  const [link, setLink] = useState("");
  const [look, setLook] = useState<DbLook | null>(null);
  const [replace, setReplace] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const closeAsking = useCallback(() => setAsking(false), []);
  const data = { link: link.trim(), replace };

  async function check() {
    if (checking || !link.trim()) return;
    setChecking(true);
    setError("");
    setLook(null);
    try { setLook(await backupDbLook({ data })); } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx({ ru: "База не ответила", en: "The database did not answer", kk: "База жауап бермеді" }));
    } finally { setChecking(false); }
  }
  const ready = look && (look.target.state === "empty" || (look.target.state === "copy" && replace));

  return (
    <section className="rounded-3xl border border-line bg-elev p-4" aria-label={tx({ ru: "Копия базы по ссылке", en: "Database copy by link", kk: "Сілтеме бойынша база көшірмесі" })}>
      <h4 className="flex items-center gap-2 text-base font-semibold"><Database className="size-5 text-accent" aria-hidden />{tx({ ru: "Копия базы по ссылке PostgreSQL", en: "Database copy by a PostgreSQL link", kk: "PostgreSQL сілтемесі бойынша база көшірмесі" })}</h4>
      <p className="mt-1 text-xs leading-relaxed text-muted">{tx({ ru: "Вся база сайта ляжет в другую базу: таблицы, пользователи, сообщения. Сайт при этом работает и остаётся на своей базе. Если связь оборвётся, в новой базе ничего не останется.", en: "The whole site database goes into another one: tables, people, messages. The site keeps working on its own database. If the connection breaks, nothing is left in the new one.", kk: "Сайттың бүкіл базасы басқа базаға көшеді. Сайт өз базасында жұмыс істей береді. Байланыс үзілсе, жаңа базада ештеңе қалмайды." })}</p>
      <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void check(); }}>
        <input className="field min-h-11 w-full min-w-0 shrink-0 font-mono text-sm sm:w-auto sm:flex-1" type="password" autoComplete="off" spellCheck={false} aria-label={tx({ ru: "Ссылка на новую базу", en: "Link to the new database", kk: "Жаңа базаға сілтеме" })}
          placeholder="postgresql://user:пароль@адрес:5432/база" value={link} onChange={(event) => { setLink(event.target.value); setLook(null); setReplace(false); setError(""); }} />
        <button type="submit" className="press min-h-11 shrink-0 rounded-full bg-subtle px-5 text-sm disabled:opacity-40" disabled={checking || !link.trim()}>{checking ? tx({ ru: "Проверяю…", en: "Checking…", kk: "Тексеріп жатырмын…" }) : tx({ ru: "Проверить", en: "Check", kk: "Тексеру" })}</button>
      </form>
      {error ? <p role="alert" className="mt-2 text-sm text-danger">{error}</p> : null}
      {look ? <div className="mt-3 space-y-2 text-sm">
        <p className="flex items-start gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />{tx({
          ru: `Отсюда: PostgreSQL ${look.source.version}, таблиц ${look.source.tables}, ${size(look.source.bytes)}. Туда: PostgreSQL ${look.target.version}.`,
          en: `From: PostgreSQL ${look.source.version}, ${look.source.tables} tables, ${size(look.source.bytes)}. To: PostgreSQL ${look.target.version}.`,
          kk: `Осыдан: PostgreSQL ${look.source.version}, ${look.source.tables} кесте, ${size(look.source.bytes)}. Мұнда: PostgreSQL ${look.target.version}.`,
        })}</p>
        {look.target.secure ? null : <p className="flex items-start gap-2 text-danger"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{tx({ ru: "Соединение без шифрования: данные пойдут открыто.", en: "The connection is not encrypted: the data will travel in the open.", kk: "Байланыс шифрланбаған: деректер ашық жіберіледі." })}</p>}
        {look.target.state === "other" ? <p className="text-danger">{tx({ ru: "В той базе уже есть чужие таблицы. Создайте пустую базу.", en: "That database already holds other tables. Create an empty one.", kk: "Ол базада бөтен кестелер бар. Бос база жасаңыз." })}</p> : null}
        {look.target.state === "copy" ? <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />{tx({ ru: "Там лежит прежняя копия VVVion. Заменить её", en: "There is an earlier VVVion copy. Replace it", kk: "Онда VVVion бұрынғы көшірмесі бар. Ауыстыру" })}</label> : null}
        <button type="button" className="press h-11 rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg disabled:opacity-40" disabled={!ready || busy} onClick={() => setAsking(true)}>{tx({ ru: "Скопировать базу", en: "Copy the database", kk: "Базаны көшіру" })}</button>
      </div> : null}
      {asking ? <MailCodeDialog title={tx({ ru: "Скопировать базу?", en: "Copy the database?", kk: "Базаны көшіру керек пе?" })} label={tx({ ru: "Скопировать", en: "Copy", kk: "Көшіру" })} danger={replace}
        send={() => backupSendCode({ data: { ...data, action: "db-copy" } })} onClose={closeAsking}
        run={async (code) => { const { id } = await backupDbCopy({ data: { ...data, mailCode: code } }); setLink(""); setLook(null); setReplace(false); onStarted(id); }}>
        <p>{tx({ ru: "По ссылке уйдут данные всех пользователей. Отправляйте их только на свой сервер.", en: "Every user's data goes to that address. Send it only to your own server.", kk: "Сілтеме бойынша барлық пайдаланушы деректері кетеді. Тек өз серверіңізге жіберіңіз." })}</p>
      </MailCodeDialog> : null}
    </section>
  );
}
