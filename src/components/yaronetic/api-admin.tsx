import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { LoaderMark } from "@/components/yaronetic/page-loader";
import {
  getApiAdmin,
  revokeUserApiKeys,
  saveApiAdmin,
  setApiModelFlag,
  searchApiAccounts,
  type ApiAccount,
  type ApiAdminDesk,
} from "@/lib/api/desk";
import { AdminActionDialog } from "./admin-action-dialog";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { settingsInput, type ApiSettings } from "@/lib/api/settings";

function textOf(value: number | null): string {
  return value == null ? "" : String(value);
}

export function ApiAdmin() {
  const [desk, setDesk] = useState<ApiAdminDesk | null>(null);
  const [draft, setDraft] = useState<ApiSettings | null>(null);
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<ApiAccount[] | null>(null);
  const [account, setAccount] = useState<ApiAccount | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [caps, setCaps] = useState({ perMinute: "", maxOutputTokens: "" });
  const modelRequests = useRef(new Set<string>());
  const [pendingModels, setPendingModels] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);

  function load() {
    setLoadFailed(false);
    void getApiAdmin()
      .then((row) => {
        setDesk(row);
        setDraft(row.settings);
        setCaps({
          perMinute: String(row.settings.perMinute),
          maxOutputTokens: String(row.settings.maxOutputTokens),
        });
      })
      .catch(() => setLoadFailed(true));
  }

  useEffect(() => {
    load();
  }, []);

  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const data = settingsInput({ ...draft, ...caps });
      const settings = await saveApiAdmin({ data });
      setDraft(settings);
      setCaps({
        perMinute: String(settings.perMinute),
        maxOutputTokens: String(settings.maxOutputTokens),
      });
      setDesk((previous) => (previous ? { ...previous, settings } : previous));
      toast("Сохранено");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не сохранилось");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(name: string, kind: "chat" | "image", enabled: boolean) {
    const key = `${kind}:${name}`;
    if (modelRequests.current.has(key)) return;
    modelRequests.current.add(key);
    setPendingModels(new Set(modelRequests.current));
    try {
      await setApiModelFlag({ data: { name, kind, enabled } });
      setDesk((previous) =>
        previous
          ? {
              ...previous,
              models: previous.models.map((model) =>
                model.kind === kind && model.name === name
                  ? { ...model, apiEnabled: enabled }
                  : model,
              ),
            }
          : previous,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Флаг не изменился");
    } finally {
      modelRequests.current.delete(key);
      setPendingModels(new Set(modelRequests.current));
    }
  }

  async function findAccounts() {
    if (searching || busy || query.trim().length < 2) return;
    setUsers(null);
    setAccount(null);
    setConfirm(false);
    setSearching(true);
    try {
      setUsers(await searchApiAccounts({ data: { query } }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Поиск не удался");
    } finally {
      setSearching(false);
    }
  }

  async function revokeAll(selected: ApiAccount) {
    if (busy || !confirm || selected.activeKeys < 1) return;
    setConfirm(false);
    setBusy(true);
    try {
      const result = await revokeUserApiKeys({ data: { userId: selected.userId } });
      toast(`Отозвано ключей: ${result.revoked}`);
      setUsers(
        (previous) =>
          previous?.map((member) =>
            member.userId === selected.userId ? { ...member, activeKeys: 0 } : member,
          ) ?? null,
      );
      setAccount({ ...selected, activeKeys: 0 });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не отозвано");
    } finally {
      setBusy(false);
    }
  }

  if (loadFailed) return <SectionUnavailable network={false} retry={load} />;
  if (!desk || !draft) return <LoaderMark className="vv-loader-sm mt-6" />;
  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-line bg-elev p-4">
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
          Сервис включён
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
          />
        </label>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Field
            label="Запросов в минуту (пусто = 30)"
            value={caps.perMinute}
            onChange={(value) => setCaps({ ...caps, perMinute: value })}
          />
          <Field
            label="Максимум токенов ответа (пусто = 4096)"
            value={caps.maxOutputTokens}
            onChange={(value) => setCaps({ ...caps, maxOutputTokens: value })}
          />
          <Field
            label="Запросов в сутки (пусто = без лимита)"
            value={textOf(draft.dailyRequests)}
            onChange={(value) =>
              setDraft({ ...draft, dailyRequests: value.trim() === "" ? null : Number(value) })
            }
          />
          <Field
            label="Токенов в сутки (пусто = без лимита)"
            value={textOf(draft.dailyTokens)}
            onChange={(value) =>
              setDraft({ ...draft, dailyTokens: value.trim() === "" ? null : Number(value) })
            }
          />
          <Field
            label="Картинок в сутки (пусто = без лимита)"
            value={textOf(draft.dailyImages)}
            onChange={(value) =>
              setDraft({ ...draft, dailyImages: value.trim() === "" ? null : Number(value) })
            }
          />
          <Field
            label="Ключей на пользователя (0 = без лимита)"
            value={String(draft.maxKeys)}
            onChange={(value) =>
              setDraft({ ...draft, maxKeys: value.trim() === "" ? 0 : Number(value) })
            }
          />
        </div>
        <button
          type="button"
          disabled={busy}
          className="press mt-3 min-h-11 rounded-xl bg-accent px-4 text-sm text-accent-fg disabled:opacity-50"
          onClick={() => void save()}
        >
          Сохранить
        </button>
        <p className="mt-3 text-xs text-muted">
          За 24 ч: {desk.stats.requests} запросов, {desk.stats.tokens} токенов, {desk.stats.images}{" "}
          картинок, {desk.stats.errors} ошибок.
        </p>
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {desk.stats.top.map((row) => (
            <li key={row.userId} className="break-words">
              {[row.name, row.email].filter(Boolean).join(" · ") || "Аккаунт не найден"} ·{" "}
              {row.requests} запросов
            </li>
          ))}
        </ul>
        <form
          className="mt-4 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void findAccounts();
          }}
        >
          <label className="block text-sm font-medium" htmlFor="api-admin-account-search">
            Найти владельца API-ключей
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="api-admin-account-search"
              value={query}
              disabled={searching || busy}
              maxLength={254}
              onChange={(event) => {
                setQuery(event.target.value);
                setUsers(null);
                setAccount(null);
                setConfirm(false);
              }}
              placeholder="Имя или почта"
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 text-sm"
            />
            <button
              type="submit"
              disabled={searching || busy || query.trim().length < 2}
              className="press min-h-11 rounded-xl border border-line px-3 text-sm disabled:opacity-50"
            >
              {searching ? "Ищем…" : "Найти"}
            </button>
          </div>
        </form>
        {users?.length === 0 ? (
          <p role="status" className="mt-2 text-sm text-muted">
            Аккаунты не найдены.
          </p>
        ) : null}
        {users?.length ? (
          <ul className="mt-2 space-y-1">
            {users.map((member) => (
              <li key={member.userId}>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={account?.userId === member.userId}
                  className="press min-h-11 w-full break-all rounded-xl border border-line px-3 py-2 text-left text-sm aria-pressed:border-accent"
                  onClick={() => {
                    setAccount(member);
                    setConfirm(false);
                  }}
                >
                  {member.name} · {member.email} · Активных ключей: {member.activeKeys}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {account && account.activeKeys > 0 ? (
          <button
            type="button"
            disabled={busy}
            className="press mt-2 min-h-11 rounded-xl border border-danger/40 px-3 text-sm text-danger"
            onClick={() => setConfirm(true)}
          >
            Отозвать все ключи…
          </button>
        ) : null}
        {account && confirm ? (
          <AdminActionDialog
            title="Отзыв API-ключей"
            danger
            confirmLabel="Отозвать все ключи"
            onCancel={() => setConfirm(false)}
            onConfirm={() => void revokeAll(account)}
          >
            Отозвать все активные ключи ({account.activeKeys} при проверке) у {account.name} (
            {account.email})? Использующие их приложения потеряют доступ к API. Отменить отзыв
            нельзя.
          </AdminActionDialog>
        ) : null}
      </section>
      <section className="rounded-2xl border border-line bg-elev p-4">
        <p className="text-sm">Доступна в API</p>
        <ul className="mt-2 space-y-1">
          {desk.models.map((model) => (
            <li
              key={`${model.kind}:${model.name}`}
              className="flex min-h-11 items-center justify-between gap-3 text-sm"
            >
              <span className="min-w-0 truncate">
                {model.displayName}{" "}
                <span className="text-xs text-muted">
                  {model.kind === "image" ? "картинка" : "чат"}
                </span>
              </span>
              <input
                type="checkbox"
                checked={model.apiEnabled}
                disabled={pendingModels.has(`${model.kind}:${model.name}`)}
                aria-busy={pendingModels.has(`${model.kind}:${model.name}`)}
                onChange={(event) => void toggle(model.name, model.kind, event.target.checked)}
                aria-label={model.name}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-xs text-muted">
      {label}
      <input
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm"
      />
    </label>
  );
}
