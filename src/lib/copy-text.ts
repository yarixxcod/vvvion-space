import { toast } from "sonner";
import { txNow } from "@/lib/lang";

export async function copyText(value: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      toast(txNow({ ru: "Скопировано", en: "Copied", kk: "Көшірілді" }));
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (!ok) throw new Error("copy");
    toast(txNow({ ru: "Скопировано", en: "Copied", kk: "Көшірілді" }));
    return true;
  } catch {
    toast.error(txNow({ ru: "Не удалось скопировать", en: "Could not copy", kk: "Көшіру мүмкін болмады" }));
    return false;
  }
}
