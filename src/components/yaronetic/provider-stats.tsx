import { Activity, AlertCircle, ChevronDown, Gauge, Layers3 } from "lucide-react";
import type { ChatStats } from "@/lib/social/admin";

const num = (n: number) => n.toLocaleString("ru-RU");
const rate = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
const usd = (n: number) => n.toLocaleString("ru-RU", {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 8,
});
const ms = (value: ChatStats["providers"][number]["p50HeadersMs"]) =>
  typeof value === "number" ? `≤${num(value)} мс` : value ? ">30 000 мс" : "—";

const errorNames: Record<string, string> = {
  "400": "Провайдер отклонил параметры",
  "401": "Ошибка авторизации у провайдера",
  "403": "Провайдер запретил доступ",
  "408": "Истекло время запроса",
  "429": "Лимит или перегрузка провайдера",
  "502": "Шлюз провайдера не ответил корректно",
  "503": "Провайдер недоступен",
  "504": "Истекло время ожидания шлюза",
  "529": "Перегрузка провайдера",
  network: "Сбой соединения",
  timeout: "Тайм-аут соединения",
  stream: "Провайдер сообщил об ошибке в потоке",
  empty: "Модель завершила поток без ответа",
  unknown: "Старые ошибки без кода",
};

function ErrorBreakdown({ errors, errorCounts }: Pick<ChatStats["providers"][number], "errors" | "errorCounts">) {
  if (!errors) return <p className="mt-3 text-xs text-muted">Ошибок нет</p>;
  return (
    <details className="group mt-3 rounded-xl border border-line">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <AlertCircle aria-hidden className="size-4 shrink-0 text-amber-500" />
        <span>Ошибки</span>
        <strong className="ml-auto tabular-nums">{num(errors)}</strong>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted group-open:rotate-180" />
      </summary>
      <ul className="space-y-2 border-t border-line px-3 py-2">
        {(errorCounts.length ? errorCounts : [{ code: "unknown", count: errors }]).map(({ code, count }) => {
          const isHttp = /^\d{3}$/.test(code);
          return (
            <li key={code} className="grid grid-cols-[1fr_auto] items-baseline gap-2 text-xs">
              <div className="min-w-0">
                {isHttp && <span className="mr-1.5 font-mono font-semibold tabular-nums">{code}</span>}
                <span className="text-muted">{errorNames[code] ?? "Ответ с ошибкой"}</span>
              </div>
              <strong className="tabular-nums">{num(count)}</strong>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function ProviderStats({ rows, totals, modelSpeeds }: {
  rows: ChatStats["providers"]; totals: ChatStats["providerTotals"]; modelSpeeds: ChatStats["modelSpeeds"];
}) {
  return (
    <section className="mt-4 min-w-0 rounded-3xl border border-line bg-elev p-3 sm:p-5">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-subtle p-2.5"><Activity aria-hidden className="size-5 text-accent" /></div>
        <div>
          <h4 className="text-sm font-semibold">Модели и провайдеры</h4>
          <p className="text-xs text-muted">Последние 14 дней</p>
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        Скорость — среднее число выходных токенов в секунду по завершённым потокам с данными от провайдера,
        без ожидания первого фрагмента. Буферизованные ответы и ответы без замера не подставляют нули.
      </p>
      <div className="mt-3 rounded-2xl border border-line bg-bg p-3">
        <h5 className="flex items-center gap-2 text-sm font-semibold">
          <Gauge aria-hidden className="size-4 shrink-0 text-accent" /> Скорость по моделям
        </h5>
        {!modelSpeeds.length ? (
          <p className="mt-2 text-xs text-muted">Пока нет замеров. Они появятся после новых потоковых ответов.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {modelSpeeds.map((model) => (
              <li key={model.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
                <span className="min-w-0 break-words text-sm font-medium">{model.model}</span>
                <div className="min-w-0 text-right">
                  <strong className="block whitespace-nowrap text-sm tabular-nums">{rate(model.tokensPerSecond)} ток/с</strong>
                  <span className="text-xs text-muted">Замеров: {num(model.samples)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {totals && <div className="mt-3 space-y-1 rounded-2xl border border-line bg-bg p-3 text-xs text-muted">
        <h5 className="flex items-center gap-2 text-sm font-semibold text-fg">
          <Layers3 aria-hidden className="size-4 shrink-0 text-accent" /> Все провайдеры
        </h5>
        <p>HTTP-попытки: {num(totals.requests)}. Итог включает удалённых провайдеров, повторы и инструменты.</p>
        {totals.reportedUsage > 0 && <p>
          Токены: {num(totals.promptTokens)} вход · {num(totals.completionTokens)} выход
          {totals.cacheReported > 0 && ` · Из кэша: ${num(totals.cachedPromptTokens)}`}
        </p>}
        {totals.pricedUsage > 0 && <p>Оценка расходов: {usd(totals.estimatedCostUsd)} ({num(totals.pricedUsage)} ответов с настроенной ценой и полными данными)</p>}
      </div>}
      {!rows.length ? (
        <p className="mt-4 text-sm text-muted">За этот период к действующим провайдерам обращений нет.</p>
      ) : (
        <>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            «Принято» означает HTTP 2xx. Ошибка внутри потока возможна даже после 2xx. p50/p95 показывают
            границы времени до заголовков или сбоя HTTP, а не до первого токена.
          </p>
          <ul className="mt-3 grid gap-3 xl:grid-cols-2">
            {rows.map((p) => (
              <li key={JSON.stringify([p.modelId, p.id, p.host, p.upstream, p.source])} className="min-w-0 rounded-2xl border border-line bg-bg p-3">
                <p className="break-words text-sm font-semibold">{p.model} · провайдер {p.slot + 1}</p>
                <p className="mt-1 break-all text-xs text-muted">
                  {p.host} · {p.upstream} · {p.source === "api" ? "API" : p.source === "telegram" ? "Telegram" : "Чат / звонок"}
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                  <div className="min-w-0 rounded-xl bg-subtle p-2"><dt className="text-muted">Попыток</dt><dd className="break-words text-sm font-semibold tabular-nums">{num(p.requests)}</dd></div>
                  <div className="min-w-0 rounded-xl bg-subtle p-2"><dt className="text-muted">Принято</dt><dd className="break-words text-sm font-semibold tabular-nums">{num(p.accepted)}</dd></div>
                  <div className="min-w-0 rounded-xl bg-subtle p-2"><dt className="text-muted">Средняя скорость</dt><dd className="break-words text-sm font-semibold tabular-nums">{p.tokensPerSecond == null ? "—" : `${rate(p.tokensPerSecond)} ток/с`}</dd>{p.generationSamples > 0 && <dd className="text-muted">Замеров: {num(p.generationSamples)}</dd>}</div>
                </dl>
                <ErrorBreakdown errors={p.errors} errorCounts={p.errorCounts} />
                <details className="mt-2 text-xs text-muted">
                  <summary className="flex min-h-11 cursor-pointer items-center">Задержки, токены и ID провайдера</summary>
                  <div className="space-y-1 pb-1">
                    <p>Среднее время HTTP-попытки: {num(p.avgMs)} мс</p>
                    {p.p50HeadersMs !== null && <p>Заголовки p50: {ms(p.p50HeadersMs)} · p95: {ms(p.p95HeadersMs)}</p>}
                    {p.p50FailureMs !== null && <p>Сбой HTTP p50: {ms(p.p50FailureMs)} · p95: {ms(p.p95FailureMs)}</p>}
                    {p.reportedUsage > 0 && <p>
                      Токены: {num(p.promptTokens)} вход · {num(p.completionTokens)} выход ({num(p.reportedUsage)} ответов с учётом)
                      {p.cacheReported > 0 ? ` · Из кэша: ${num(p.cachedPromptTokens)} (${num(p.cacheReported)} ответов с данными о кэше)` : " · Провайдер не сообщил о кэше"}
                    </p>}
                    {p.pricedUsage > 0 && <p>Оценка расходов: {usd(p.estimatedCostUsd)} ({num(p.pricedUsage)} ответов с настроенной ценой)</p>}
                    <p>ID для настройки цены: <code className="break-all">{p.id}</code></p>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
