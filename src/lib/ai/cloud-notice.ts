import { toast } from "sonner";
import { saveCloudChat } from "./cloud";
import { txNow } from "@/lib/lang";
import type { Chat } from "./types";

export async function saveCloudChatNotice(chat: Chat) {
  const outcome = await saveCloudChat({ data: chat });
  if (!outcome.ok && outcome.reason === "size") {
    toast.warning(txNow({
      ru: "Диалог слишком большой для синхронизации. Новые изменения остались на этом устройстве.",
      en: "This chat is too large to sync. Recent changes remain on this device.",
      kk: "Бұл чат синхрондау үшін тым үлкен. Соңғы өзгерістер осы құрылғыда қалды.",
    }), { id: `chat-size-${chat.id}` });
  }
  return outcome;
}
