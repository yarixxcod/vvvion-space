import { useEffect, useState } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { PersonFace } from "@/components/yaronetic/person-face";
import { useLang, useTx } from "@/lib/lang";
import { readAgentChat, type readAgentProfile } from "@/lib/social/circle-agent";

type AgentProfile = Awaited<ReturnType<typeof readAgentProfile>>;

export function AgentThread({ profile, onProfile, onBack }: {
  profile: AgentProfile; onProfile: (profile: AgentProfile) => void; onBack: () => void;
}) {
  const tx = useTx();
  const lang = useLang();
  const [chat, setChat] = useState<Awaited<ReturnType<typeof readAgentChat>>>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    let pending = false;
    const read = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await readAgentChat();
        if (live) { setChat(result); onProfile(result.agent); setError(false); }
      } catch {
        if (live) setError(true);
      } finally {
        pending = false;
      }
    };
    void read();
    const timer = window.setInterval(() => void read(), 8000);
    return () => { live = false; window.clearInterval(timer); };
  }, [onProfile]);
  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-line px-3 pb-2 pt-[max(.5rem,env(safe-area-inset-top))] lg:pt-2">
        <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted lg:hidden" aria-label={tx({ ru: "К диалогам", en: "Back to chats", kk: "Чаттарға оралу" })} onClick={onBack}><ArrowLeft className="size-5" /></button>
        <PersonFace name="VVVion Agent" image={profile?.image} userId={profile?.id} size={40} />
        <div>
          <h2 className="text-sm font-medium">VVVion Agent</h2>
          <p className="text-xs text-faint">{tx({ ru: "Объявления и уведомления", en: "Announcements and notifications", kk: "Хабарландырулар мен ескертулер" })}</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
        {error ? <p className="text-sm text-danger">{tx({ ru: "Не удалось загрузить уведомления.", en: "Could not load notifications.", kk: "Ескертулер жүктелмеді." })}</p> : null}
        {!error && chat?.messages.length === 0 ? <p className="text-sm text-muted">{tx({ ru: "Здесь появятся объявления и уведомления VVVion Space.", en: "VVVion Space announcements and notifications will appear here.", kk: "VVVion Space хабарландырулары мен ескертулері осында шығады." })}</p> : null}
        {!chat && !error ? <p className="text-sm text-muted">{tx({ ru: "Загрузка…", en: "Loading…", kk: "Жүктелуде…" })}</p> : null}
        <ol className="mx-auto grid max-w-xl gap-3">
          {chat?.messages.map((message) => (
            <li key={message.id} className="rounded-2xl border border-line bg-elev p-4">
              <p className="text-sm font-medium">{message.title}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">{message.body}</p>
              <time className="mt-2 block text-xs text-faint" dateTime={message.at}>{new Date(message.at).toLocaleString({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" }[lang])}</time>
            </li>
          ))}
        </ol>
      </div>
      <footer className="flex items-center justify-center gap-2 border-t border-line p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] text-xs text-faint"><LockKeyhole className="size-3.5" /> {tx({ ru: "Только для чтения", en: "Read only", kk: "Тек оқуға арналған" })}</footer>
    </section>
  );
}
