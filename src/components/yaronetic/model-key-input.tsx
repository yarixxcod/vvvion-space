import { Spinner } from "./spinner";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { SecretInput } from "@/components/yaronetic/secret-input";
import { revealModelKey, type ModelKeyRef } from "@/lib/social/model-key-admin";
import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

const VISIBLE_MS = 20_000;

type Props = ComponentProps<typeof SecretInput> & { saved?: ModelKeyRef };

export function ModelKeyInput({ saved, ...input }: Props) {
  // A save/reorder can replace the row without navigating. Keep revealed state
  // scoped to one displayed, persisted provider, never in the editable draft.
  const identity = saved
    ? JSON.stringify([saved.kind, saved.name, saved.kind === "catalog" ? saved.providerId : null])
    : "";
  return input.value || !saved ? (
    <SecretInput key={identity} {...input} />
  ) : (
    <SavedKeyInput key={identity} saved={saved} {...input} />
  );
}

function SavedKeyInput({ saved, ...input }: Omit<Props, "saved"> & { saved: ModelKeyRef }) {
  const tx = useTx();
  const [revealed, setRevealed] = useState("");
  const [loading, setLoading] = useState(false);
  const requestState = useRef({ generation: 0, timer: undefined as number | undefined });
  useEffect(() => {
    const state = requestState.current;
    const hide = () => {
      state.generation++;
      window.clearTimeout(state.timer);
      setRevealed("");
      setLoading(false);
    };
    const hidden = () => {
      if (document.hidden) hide();
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      state.generation++;
      window.clearTimeout(state.timer);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  async function toggle() {
    const state = requestState.current;
    if (revealed) {
      state.generation++;
      window.clearTimeout(state.timer);
      setRevealed("");
      return;
    }
    const request = ++state.generation;
    setLoading(true);
    try {
      const { apiKey } = await revealModelKey({ data: saved });
      if (request !== state.generation || document.hidden) return;
      if (!apiKey) throw new Error("Missing saved key");
      setRevealed(apiKey);
      state.timer = window.setTimeout(() => setRevealed(""), VISIBLE_MS);
    } catch {
      if (request === state.generation)
        toast.error(
          tx({
            ru: "Не удалось показать сохранённый ключ",
            en: "Couldn't reveal the saved key",
            kk: "Сақталған кілтті көрсету мүмкін болмады",
          }),
        );
    } finally {
      if (request === state.generation) setLoading(false);
    }
  }

  const label = revealed
    ? tx({ ru: "Скрыть сохранённый ключ", en: "Hide saved key", kk: "Сақталған кілтті жасыру" })
    : tx({
        ru: "Показать сохранённый ключ",
        en: "Reveal saved key",
        kk: "Сақталған кілтті көрсету",
      });
  return (
    <div className="relative">
      <input
        className={cn("field pr-11", input.className)}
        aria-label={input.label}
        type={revealed ? "text" : "password"}
        value={revealed}
        readOnly={Boolean(revealed)}
        maxLength={input.maxLength}
        onChange={(event) => input.onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        placeholder={input.placeholder}
        disabled={input.disabled}
      />
      <button
        type="button"
        className="press absolute inset-y-0 right-0 grid w-11 place-items-center rounded-e-2xl text-muted focus-visible:outline-offset-[-2px] disabled:opacity-40"
        aria-label={label}
        title={label}
        disabled={input.disabled || loading}
        onClick={() => void toggle()}
      >
        {loading ? (
          <Spinner className="size-4" />
        ) : revealed ? (
          <EyeOff className="size-4" />
        ) : (
          <Eye className="size-4" />
        )}
      </button>
    </div>
  );
}
