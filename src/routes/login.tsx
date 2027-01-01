import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AuthForm } from "@/components/yaronetic/auth-form";
import { LoginStage } from "@/components/yaronetic/login-stage";
import { authEnabled } from "@/lib/auth/client";
import { safeAppPath } from "@/lib/auth/safe-path";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { ui, documentHeadLang, normalizeLang, type Lang } from "@/lib/i18n";
import { LangSwitch, useLang, useTx } from "@/lib/lang";

const COPY = {
  ru: { title: "Вход — vvvion.space", description: "Вход в vvvion.space по почте и паролю. Чат с ИИ и круг." },
  en: { title: "Sign in — vvvion.space", description: "Sign in to vvvion.space with email and a password. AI chat and circle." },
  kk: { title: "Кіру — vvvion.space", description: "vvvion.space-ке пошта мен құпия сөзбен кіру. ЖИ-мен чат және шеңбер." },
} as const;

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang; redirect?: string; mode?: "in" } => {
    const lang = normalizeLang(search.lang);
    const redirect = typeof search.redirect === "string" ? safeAppPath(search.redirect) : undefined;
    return {
      ...(lang ? { lang } : {}),
      ...(redirect && redirect !== "/" ? { redirect } : {}),
      ...(search.mode === "in" ? { mode: "in" as const } : {}),
    };
  },
  head: ({ match, matches }) => {
    const copy = COPY[documentHeadLang(match.search.lang, matches)];
    return {
      meta: [
        { title: copy.title },
        { name: "description", content: copy.description },
        { name: "robots", content: "noindex, follow" },
      ],
    };
  },
  component: Login,
});

function Login() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const lang = useLang();
  const tx = useTx();
  const { user, isPending } = useCurrentUserState();
  const next = safeAppPath(search.redirect);
  const signedIn = Boolean(authEnabled && user && !user.isDevFallback);
  useEffect(() => {
    if (!authEnabled || isPending || !signedIn) return;
    void navigate({ href: next, replace: true });
  }, [isPending, navigate, next, signedIn]);
  if (authEnabled && (isPending || signedIn)) {
    return (
      <main className="grid min-h-dvh place-items-center bg-bg text-fg">
        <p className="text-sm text-muted">{ui(lang, "wait")}</p>
      </main>
    );
  }
  return (
    <main className="lgs-page">
      <LoginStage next={next} corner={<LangSwitch compact />} backLabel={tx({ ru: "Вернуться в чат", en: "Back to chat", kk: "Чатқа оралу" })} onBack={() => void navigate({ to: "/", search: { lang, app: true } })}>
        <AuthForm key={search.mode ?? "up"} start={search.mode} redirectTo={next} />
      </LoginStage>
    </main>
  );
}
