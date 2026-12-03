import type { ErrorComponentProps } from "@tanstack/react-router";
import { useRouter } from "@tanstack/react-router";
import { isNetworkError } from "@/lib/load-error";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";

export function AppErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main className="grid min-h-dvh bg-bg text-fg">
      <SectionUnavailable network={isNetworkError(error)} retry={() => {
        reset();
        void router.invalidate().catch(() => undefined);
      }} />
    </main>
  );
}

export function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-6 text-center text-fg">
      <title>Страница не найдена — vvvion.space</title>
      <div className="max-w-sm">
        <h1 className="font-serif text-4xl tracking-tight">Страница не найдена</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">Такого адреса нет или ссылка уже не действует.</p>
        <a href="/" className="press mt-5 inline-flex h-11 items-center rounded-2xl bg-accent px-4 text-sm font-medium text-accent-fg">
          На главную
        </a>
      </div>
    </main>
  );
}
