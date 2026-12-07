import { toast } from "sonner";
import { txNow } from "@/lib/lang";

export async function copyText(value: string, { notify = true }: { notify?: boolean } = {}) {
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      copied = true;
    }
  } catch {
    /* fall through */
  }
  if (!copied) {
    const focused = document.activeElement;
    const area = document.createElement("textarea");
    try {
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "0";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.focus({ preventScroll: true });
      area.select();
      copied = document.execCommand("copy");
    } catch {
      /* leave the link available for manual copying */
    } finally {
      area.remove();
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
    }
  }
  if (notify) {
    const options = { id: "vvvion:clipboard", position: "top-center" as const, duration: 1800 };
    if (copied) toast.success(txNow({ ru: "Скопировано", en: "Copied", kk: "Көшірілді" }), options);
    else toast.error(txNow({ ru: "Не удалось скопировать", en: "Could not copy", kk: "Көшіру мүмкін болмады" }), options);
  }
  return copied;
}
