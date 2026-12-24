import { ListEnd, ListPlus, ListStart } from "lucide-react";
import { toast } from "sonner";
import type { Lang } from "@/lib/i18n";
import { askPlaylist, songOf } from "@/lib/music/lists-client";
import { addSongs, type Song } from "@/lib/player/store";

/** Menu rows of a music file, the same on both disks. */
export function musicActions(song: Song, tx: (copy: Record<Lang, string>) => string) {
  const queued = (where: "next" | "end") => () => {
    if (addSongs([song], where)) toast(where === "next" ? tx({ ru: "Сыграет следующим", en: "Plays next", kk: "Келесі болып ойнайды" }) : tx({ ru: "Добавлено в очередь", en: "Added to the queue", kk: "Кезекке қосылды" }));
  };
  return [
    { label: tx({ ru: "Играть следующим", en: "Play next", kk: "Келесі ойнату" }), icon: <ListStart className="size-4" />, onClick: queued("next") },
    { label: tx({ ru: "В конец очереди", en: "Add to the queue", kk: "Кезек соңына" }), icon: <ListEnd className="size-4" />, onClick: queued("end") },
    { label: tx({ ru: "В плейлист", en: "Add to a playlist", kk: "Плейлистке" }), icon: <ListPlus className="size-4" />, onClick: () => askPlaylist([songOf({ src: song.src, file: song.name, title: "", artist: "" })]) },
  ];
}
