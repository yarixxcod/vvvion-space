import type { ChatStats } from "@/lib/social/admin";
export function ProviderStats({ rows, totals }: { rows: ChatStats["providers"]; totals: ChatStats["providerTotals"] }) {
  const max = Math.max(1, ...rows.map((row) => row.requests));
  const num = (n: number) => n.toLocaleString("ru-RU");
  const usd = (value: number) => value.toLocaleString("ru-RU", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 8,
  });
  const ms = (value: ChatStats["providers"][number]["p50HeadersMs"]) =>
    typeof value === "number" ? `≤${num(value)} мс` : value ? ">30 000 мс" : "—";
  return (
    <section className="mt-4 rounded-3xl border border-line bg-elev p-4">
      <h4 className="text-sm font-semibold">Куда уходят запросы</h4>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        Карточки только действующих провайдеров с обращениями за 14 дней. В общей сумме учитываются и удалённые. Повторы и обращения инструментов считаются отдельно.
        «Принято» — HTTP 2xx, а не гарантия полного ответа. Токены считаются только по данным провайдера. p50/p95 — границы интервалов до HTTP-заголовков или завершения неудачной попытки. Это не время до первого токена. Строки с учтёнными расходами идут первыми.
      </p>
      {totals && <div className="mt-3 space-y-1 rounded-2xl border border-line bg-bg p-3 text-xs text-muted">
        <p className="text-sm font-medium">Все провайдеры за 14 дней</p>
        <p>HTTP-попытки: {num(totals.requests)}</p>
        {totals.reportedUsage > 0 && <p>
          Токены: {num(totals.promptTokens)} вход · {num(totals.completionTokens)} выход
          {totals.cacheReported > 0 && ` · Из кэша: ${num(totals.cachedPromptTokens)}`}
        </p>}
        {totals.pricedUsage > 0 && <p>Оценка расходов: {usd(totals.estimatedCostUsd)} ({num(totals.pricedUsage)} ответов с настроенной ценой и полными данными)</p>}
      </div>}
      {!rows.length ? (
        <p className="mt-4 text-sm text-muted">За этот период к действующим провайдерам обращений нет.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((p) => (
            <li
              key={`${p.model}:${p.id}:${p.host}:${p.upstream}:${p.source}`}
              className="rounded-2xl border border-line bg-bg p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {p.model} · провайдер {p.slot + 1}
                </span>
                <strong className="text-lg tabular-nums">{num(p.requests)}</strong>
              </div>
              <p className="mt-1 break-all text-sm text-muted">{p.host}</p>
              <p className="mt-1 break-all text-xs text-faint">
                {p.upstream} ·{" "}
                {p.source === "api" ? "API" : p.source === "telegram" ? "Telegram" : "Чат / звонок"}
              </p>
              <details className="mt-1 text-xs text-muted">
                <summary className="cursor-pointer">ID для настройки цены</summary>
                <code className="break-all">{p.id}</code>
              </details>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${Math.max(2, (p.requests / max) * 100)}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-muted">
                Принято: {num(p.accepted)} · Ошибки: {num(p.errors)} · Среднее время попытки: {num(p.avgMs)}{" "}
                мс
              </p>
              {p.p50HeadersMs !== null && <p className="mt-1 text-xs text-muted">
                Заголовки p50: {ms(p.p50HeadersMs)} · p95: {ms(p.p95HeadersMs)}
              </p>}
              {p.p50FailureMs !== null && <p className="mt-1 text-xs text-muted">
                Ошибки p50: {ms(p.p50FailureMs)} · p95: {ms(p.p95FailureMs)}
              </p>}
              {p.reportedUsage > 0 && <p className="mt-1 text-xs text-muted">
                Токены: {num(p.promptTokens)} вход · {num(p.completionTokens)} выход ({num(p.reportedUsage)} ответов с учётом)
                {p.cacheReported > 0 ? ` · Из кэша: ${num(p.cachedPromptTokens)} (${num(p.cacheReported)} ответов с данными о кэше)` : " · Провайдер не сообщил о кэше"}
              </p>}
              {p.pricedUsage > 0 && <p className="mt-1 text-xs text-muted">
                Оценка расходов: {usd(p.estimatedCostUsd)} ({num(p.pricedUsage)} ответов с настроенной ценой и полными данными)
              </p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
