import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { toast } from "sonner";
import { shareOut } from "@/lib/app-bridge";
import { useTx } from "@/lib/lang";
import { previewPathPrefix } from "@/lib/preview-path-prefix";

function publicLink(token: string, at: string) {
  const prefix = previewPathPrefix(window.location.hostname, window.location.pathname) ?? "";
  return `${window.location.origin}${prefix}/${at}/${token}`;
}

/** One sheet for every public link: see it, share it, close it. */
export function ShareBox({ name, note, at = "d", peek, create, drop, onClose }: {
  name: string; note?: string; /** The first part of the address: the Disk, a file of the Megadisk or a project. */ at?: "d" | "s" | "w"; onClose: () => void;
  peek: () => Promise<string | null>; create: () => Promise<{ token: string }>; drop: () => Promise<unknown>;
}) {
  const tx = useTx();
  const peekRef = useRef(peek);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setNode(document.body), []);
  useEffect(() => {
    let stop = false;
    void peekRef.current()
      .then((value) => {
        if (!stop) setToken(value);
      })
      .catch(() => {
        if (!stop) setToken(null);
      });
    return () => {
      stop = true;
    };
  }, []);
  if (!node) return null;
  const url = token ? publicLink(token, at) : "";
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tx({ ru: "Публичная ссылка", en: "Public link", kk: "Жалпы сілтеме" })}
        className="vv-sheet w-full max-w-md px-4 pt-3"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium tracking-[0.16em] text-faint uppercase">{tx({ ru: "Публичная ссылка", en: "Public link", kk: "Жалпы сілтеме" })}</p>
            <h2 className="mt-1 truncate text-base font-medium">{name}</h2>
            <p className="mt-1 text-sm text-muted">{tx({ ru: "По ссылке можно смотреть и скачивать. Вход не нужен.", en: "Anyone with the link can view and download. No sign-in.", kk: "Сілтемемен қарап, жүктеп алуға болады. Кіру керек емес." })}</p>
            {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
          </div>
          <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}>
            <X className="size-4" />
          </button>
        </div>
        {token === undefined ? <p className="mt-4 text-sm text-faint">…</p> : null}
        {token === null ? (
          <button
            type="button"
            disabled={busy}
            className="press mt-4 h-11 w-full rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40"
            onClick={() => {
              setBusy(true);
              void create()
                .then((row) => setToken(row.token))
                .catch((err) => toast.error(err instanceof Error ? err.message : tx({ ru: "Ссылка не создалась", en: "The link was not created", kk: "Сілтеме жасалмады" })))
                .finally(() => setBusy(false));
            }}
          >
            {tx({ ru: "Создать ссылку", en: "Create link", kk: "Сілтеме жасау" })}
          </button>
        ) : null}
        {token ? (
          <div className="mt-4">
            <input readOnly className="field font-mono text-xs" value={url} aria-label={tx({ ru: "Ссылка", en: "Link", kk: "Сілтеме" })} onFocus={(event) => event.currentTarget.select()} />
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="press h-11 flex-1 rounded-2xl bg-accent text-sm font-medium text-accent-fg"
                onClick={() => {
                  void shareOut({ url, title: name, text: name }).then((how) => {
                    if (how === "copy") toast(tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" }));
                  });
                }}
              >
                {tx({ ru: "Поделиться", en: "Share", kk: "Бөлісу" })}
              </button>
              <button
                type="button"
                disabled={busy}
                className="press h-11 rounded-2xl border border-line px-3 text-sm text-danger"
                onClick={() => {
                  setBusy(true);
                  void drop()
                    .then(() => setToken(null))
                    .catch((err) => toast.error(err instanceof Error ? err.message : tx({ ru: "Не удалось закрыть", en: "Could not close", kk: "Жабылмады" })))
                    .finally(() => setBusy(false));
                }}
              >
                {tx({ ru: "Закрыть доступ", en: "Stop sharing", kk: "Жабу" })}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>,
    node,
  );
}
