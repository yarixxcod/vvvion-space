import { useSyncExternalStore } from "react";
import { changeMusicList, createMusicList, likeTrack, musicLists } from "./lists";
import { listSrc, type ListSong, type MusicList } from "./list-core";

type State = { ready: boolean; signedOut: boolean; lists: MusicList[]; liked: ReadonlySet<string>; asking: ListSong[] | null };
let state: State = { ready: false, signedOut: false, lists: [], liked: new Set(), asking: null };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const put = (patch: Partial<State>) => { state = { ...state, ...patch }; for (const fn of listeners) fn(); };
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const SERVER = state;

export const useMusicLists = () => useSyncExternalStore(subscribe, () => state, () => SERVER);
export const likedHere = (src: string) => state.liked.has(src);
export function loadMusicLists(again = false) {
  if (state.ready && !again) return Promise.resolve();
  loading ??= musicLists().then(({ lists, liked }) => put({ ready: true, signedOut: false, lists, liked: new Set(liked) }))
    .catch(() => put({ ready: true, signedOut: !state.lists.length })).finally(() => { loading = null; });
  return loading;
}
export function forgetMusicLists() { put({ ready: false, signedOut: false, lists: [], liked: new Set(), asking: null }); }

export const songOf = (track: { src: string; file: string; title: string; artist: string }): ListSong | null => {
  const src = listSrc(track.src);
  return src ? { src, file: track.file, title: track.title, artist: track.artist } : null;
};

export async function toggleLike(song: ListSong) {
  const on = !state.liked.has(song.src);
  const flip = (add: boolean) => { const liked = new Set(state.liked); if (add) liked.add(song.src); else liked.delete(song.src); put({ liked }); };
  flip(on);
  try { await likeTrack({ data: { song, on } }); } catch (error) { flip(!on); throw error; }
  void loadMusicLists(true);
}

/** Opens the "add to a playlist" sheet from any screen. */
export function askPlaylist(songs: (ListSong | null)[]) { const asking = songs.filter((song): song is ListSong => song !== null); if (asking.length) { void loadMusicLists(); put({ asking }); } }
export const closeAsk = () => put({ asking: null });

export async function newList(name: string, songs: ListSong[]) { put({ lists: await createMusicList({ data: { name, songs } }) }); }
export async function editList(id: string, op: "rename" | "delete" | "add" | "remove" | "cover", extra: { name?: string; songs?: ListSong[] } = {}) {
  put({ lists: await changeMusicList({ data: { id, op, ...extra } }) });
  if (state.lists.some((list) => list.id === id && list.kind === "liked")) void loadMusicLists(true);
}
