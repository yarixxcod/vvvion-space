import { useEffect, useId, useRef, useState } from "react";
import { Check, RotateCcw, ShieldCheck, Terminal } from "lucide-react";
import { toast } from "sonner";
import { AdminActionDialog } from "@/components/yaronetic/admin-action-dialog";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { useLang, useTx } from "@/lib/lang";
import { getAdminAgentPrompt, saveAdminAgentPrompt } from "@/lib/social/agent-prompt-admin";
import { uiLocale } from "@/lib/ui-format";

type PromptState = Awaited<ReturnType<typeof getAdminAgentPrompt>>;

export function AgentPromptAdmin() {
  const tx = useTx();
  const lang = useLang();
  const fieldId = useId();
  const [state, setState] = useState<PromptState | null>(null);
  const [draft, setDraft] = useState("");
  const [failure, setFailure] = useState<"load" | "save" | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"reset" | "reload" | null>(null);
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    void getAdminAgentPrompt().then(
      (current) => {
        if (!active) return;
        setState(current);
        setDraft(current.prompt);
      },
      () => {
        if (active) setFailure("load");
      },
    );
    return () => {
      active = false;
    };
  }, [revision]);

  const reload = () => {
    setState(null);
    setFailure(null);
    setRevision((value) => value + 1);
  };
  if (!state)
    return failure === "load" ? (
      <SectionUnavailable network={false} retry={reload} />
    ) : (
      <PageLoader compact />
    );

  const changed = draft !== state.prompt;
  const count = new Intl.NumberFormat(uiLocale(lang));
  const changedLabel = tx({
    ru: "Есть несохранённые изменения",
    en: "Unsaved changes",
    kk: "Сақталмаған өзгерістер бар",
  });

  async function publish(prompt: string | null) {
    if (!state || pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const updated = await saveAdminAgentPrompt({ data: { prompt, revision: state.revision } });
      setState(updated);
      setDraft(updated.prompt);
      toast.success(
        prompt === null
          ? tx({
              ru: "Стандартный промпт восстановлен",
              en: "Default prompt restored",
              kk: "Әдепкі промпт қалпына келтірілді",
            })
          : tx({
              ru: "Системный промпт сохранён",
              en: "System prompt saved",
              kk: "Жүйелік промпт сақталды",
            }),
      );
    } catch {
      setFailure("save");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      className="mx-auto mt-4 w-full min-w-0 max-w-5xl rounded-3xl border border-line bg-elev p-4 sm:p-6"
      aria-labelledby={`${fieldId}-title`}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent">
          <Terminal className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id={`${fieldId}-title`} className="text-lg font-semibold">
            {tx({ ru: "Системный промпт", en: "System prompt", kk: "Жүйелік промпт" })}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            {tx({
              ru: "Общий инженерный шаблон для моделей из каталога VVVion в ИИ-чате. Сохранённый текст применяется со следующего запроса, без перезапуска.",
              en: "The shared engineering template for VVVion catalog models in AI chat. Changes apply from the next request, without a restart.",
              kk: "ЖИ чатындағы VVVion каталогы модельдеріне ортақ инженерлік үлгі. Сақталған мәтін келесі сұраудан бастап қайта іске қоспай қолданылады.",
            })}
          </p>
        </div>
      </div>
      <p className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-subtle px-3 py-2.5 text-xs leading-relaxed text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
        <span>
          {tx({
            ru: "Роль из карточки модели определяет её голос и характер. Доступ к инструментам и защитные проверки задаются отдельно.",
            en: "A model’s catalog role defines its voice and personality. Tool permissions and safeguards are enforced separately.",
            kk: "Модель карточкасындағы рөл оның дауысы мен мінезін анықтайды. Құралдарға рұқсат пен қорғаныс тексерістері бөлек басқарылады.",
          })}
        </span>
      </p>

      <form
        className="mt-4 space-y-3"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && changed && draft.trim()) void publish(draft);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={fieldId} className="text-sm font-medium">
            {tx({ ru: "Инженерный шаблон", en: "Engineering template", kk: "Инженерлік үлгі" })}
          </label>
          <span className="rounded-full border border-line bg-subtle px-2.5 py-1 text-xs text-muted">
            {state.customized
              ? tx({
                  ru: "Своя версия активна",
                  en: "Custom version active",
                  kk: "Жеке нұсқа белсенді",
                })
              : tx({
                  ru: "Стандартная версия активна",
                  en: "Default version active",
                  kk: "Әдепкі нұсқа белсенді",
                })}
          </span>
        </div>
        <p id={`${fieldId}-secrets`} className="text-xs leading-relaxed text-muted">
          {tx({
            ru: "Не добавляйте пароли и API-ключи: шаблон отправляется провайдерам моделей.",
            en: "Do not add passwords or API keys: the template is sent to model providers.",
            kk: "Құпиясөздер мен API кілттерін қоспаңыз: үлгі модель провайдерлеріне жіберіледі.",
          })}
        </p>
        <textarea
          id={fieldId}
          aria-describedby={`${fieldId}-secrets ${fieldId}-status`}
          rows={10}
          className="field block w-full resize-y rounded-2xl bg-bg p-3 font-mono leading-relaxed sm:p-4"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={state.maxLength}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          disabled={busy}
          required
        />
        <div
          id={`${fieldId}-status`}
          className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted"
        >
          <span aria-live="polite">
            {changed
              ? changedLabel
              : tx({
                  ru: "Открыта активная версия",
                  en: "Showing the active version",
                  kk: "Белсенді нұсқа ашық",
                })}
          </span>
          <span className="tabular-nums">
            {count.format(draft.length)} / {count.format(state.maxLength)}
          </span>
        </div>
        {failure === "save" ? (
          <div role="alert" className="rounded-xl border border-line p-3 text-sm">
            <p>
              {tx({
                ru: "Не удалось сохранить. Правки остались в поле. Если шаблон меняли в другой вкладке, загрузите активную версию.",
                en: "Could not save. Your edits are still in the field. If the template changed in another tab, reload the active version.",
                kk: "Сақталмады. Өзгерістер өрісте қалды. Үлгі басқа қойындыда өзгерсе, белсенді нұсқаны қайта жүктеңіз.",
              })}
            </p>
            <button
              type="button"
              className="press mt-1 min-h-11 text-accent underline"
              onClick={() => (changed ? setConfirm("reload") : reload())}
            >
              {tx({
                ru: "Загрузить активную версию",
                en: "Reload active version",
                kk: "Белсенді нұсқаны жүктеу",
              })}
            </button>
          </div>
        ) : null}
        <div className="grid gap-2 sm:flex sm:flex-wrap">
          <button
            type="submit"
            disabled={busy || !changed || !draft.trim()}
            className="press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg disabled:opacity-40"
          >
            <Check className="size-4" aria-hidden="true" />
            {busy
              ? tx({ ru: "Сохраняю…", en: "Saving…", kk: "Сақталуда…" })
              : tx({
                  ru: "Сохранить и применить",
                  en: "Save and apply",
                  kk: "Сақтау және қолдану",
                })}
          </button>
          {state.customized || changed ? (
            <button
              type="button"
              disabled={busy}
              className="press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm disabled:opacity-40"
              onClick={() => setConfirm("reset")}
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              {tx({
                ru: "Восстановить стандартный",
                en: "Restore default",
                kk: "Әдепкі нұсқаны қалпына келтіру",
              })}
            </button>
          ) : null}
        </div>
      </form>
      {state.customized ? (
        <details className="mt-4 rounded-xl border border-line bg-bg text-sm">
          <summary className="cursor-pointer px-3 py-3 font-medium">
            {tx({
              ru: "Показать стандартный шаблон",
              en: "Show default template",
              kk: "Әдепкі үлгіні көрсету",
            })}
          </summary>
          <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words border-t border-line p-3 font-mono text-xs text-muted">
            {state.defaultPrompt}
          </pre>
        </details>
      ) : null}
      {confirm ? (
        <AdminActionDialog
          title={
            confirm === "reset"
              ? tx({
                  ru: "Восстановить стандартный промпт?",
                  en: "Restore the default prompt?",
                  kk: "Әдепкі промптты қалпына келтіру керек пе?",
                })
              : tx({
                  ru: "Загрузить активную версию?",
                  en: "Reload the active version?",
                  kk: "Белсенді нұсқаны жүктеу керек пе?",
                })
          }
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            if (confirm === "reload") reload();
            else if (!state.customized) {
              setDraft(state.prompt);
              setFailure(null);
            } else void publish(null);
          }}
        >
          {confirm === "reset" && state.customized
            ? tx({
                ru: "Стандартный шаблон заменит текущий и будет применяться к новым запросам.",
                en: "The default will replace the active template for new requests.",
                kk: "Әдепкі үлгі белсенді үлгіні алмастырып, жаңа сұрауларға қолданылады.",
              })
            : tx({
                ru: "Несохранённые изменения будут потеряны.",
                en: "Your unsaved changes will be lost.",
                kk: "Сақталмаған өзгерістер жоғалады.",
              })}
        </AdminActionDialog>
      ) : null}
    </section>
  );
}
