import { useEffect, useState } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { PersonFace } from "@/components/yaronetic/person-face";
import { readAgentChat, type readAgentProfile } from "@/lib/social/circle-agent";

type AgentProfile = Awaited<ReturnType<typeof readAgentProfile>>;

export function AgentThread({ profile, onProfile, onBack }: {
  profile: AgentProfile; onProfile: (profile: AgentProfile) => void; onBack: () => void;
}) {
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
      <header className="flex items-center gap-3 border-b border-line px-3 py-2">
        <button type="button" className="press grid size-9 place-items-center rounded-xl text-muted xl:hidden" aria-label="К диалогам" onClick={onBack}><ArrowLeft className="size-5" /></button>
        <PersonFace name="VVVion Agent" image={profile?.image} userId={profile?.id} size={40} />
        <div>
          <h2 className="text-sm font-medium">VVVion Agent</h2>
          <p className="text-xs text-faint">Объявления и уведомления</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
        {error ? <p className="text-sm text-danger">Не удалось загрузить уведомления.</p> : null}
        {!error && chat?.messages.length === 0 ? <p className="text-sm text-muted">Здесь появятся объявления и уведомления VVVion Space.</p> : null}
        {!chat && !error ? <p className="text-sm text-muted">Загрузка…</p> : null}
        <ol className="mx-auto grid max-w-xl gap-3">
          {chat?.messages.map((message) => (
            <li key={message.id} className="rounded-2xl border border-line bg-elev p-4">
              <p className="text-sm font-medium">{message.title}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">{message.body}</p>
              <time className="mt-2 block text-xs text-faint" dateTime={message.at}>{new Date(message.at).toLocaleString()}</time>
            </li>
          ))}
        </ol>
      </div>
      <footer className="flex items-center justify-center gap-2 border-t border-line p-3 text-xs text-faint"><LockKeyhole className="size-3.5" /> Только для чтения</footer>
    </section>
  );
}
