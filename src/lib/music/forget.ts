import { forgetKept } from "@/lib/player/kept";
import { forgetPlayer } from "@/lib/player/store";
import { forgetMusic } from "./info";
import { forgetMusicLists } from "./lists-client";

/** The queue, playlists and covers of the person who is leaving. */
export async function forgetMusicHere() {
  forgetPlayer();
  forgetMusicLists();
  forgetKept();
  await forgetMusic();
}
