import { useEffect, useState, useSyncExternalStore } from "react";
import { PetFace } from "./look-face";
import type { FaceMood, FaceVariant } from "./model-face";
import { actPet, getPetLooks } from "@/lib/pet/pet";
import { lookCode } from "@/lib/pet/look-core";
import type { PetLook } from "@/lib/pet/look.server";

/** The look the account wears now. It stands wherever the figure of the assistant does: beside answers, in a call, in the settings and at home. */
const KEY = "vv-worn-look";
let now: PetLook | null = null, owner = "";
const ears = new Set<() => void>();
const tell = () => { for (const ear of ears) ear(); };
const hear = (ear: () => void) => { ears.add(ear); return () => { ears.delete(ear); }; };
/** The last look known on this device stands there from the first moment; another account never sees it. */
export function openWornLook(user: string | null) {
  if ((user ?? "") === owner) return;
  owner = user ?? ""; now = null;
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as { user?: string; look?: PetLook } | null;
    if (user && kept?.user === user && kept.look) { const code = lookCode(kept.look.code); if (code.length) now = { id: String(kept.look.id), title: String(kept.look.title), code }; }
    else localStorage.removeItem(KEY);
  } catch { /* nothing kept */ }
  tell();
}
export function setWornLook(look: PetLook | null) {
  if (now?.id === look?.id) return;
  now = look;
  try { if (look && owner) localStorage.setItem(KEY, JSON.stringify({ user: owner, look })); else localStorage.removeItem(KEY); } catch { /* full or closed */ }
  tell();
}
export const wornLook = () => now;
export const useWornLook = () => useSyncExternalStore(hear, wornLook, () => null);

/** The assistant of this account: in the look made for it, or with the face chosen in the settings. */
export function MyFace({ variant, mood, size }: { variant?: FaceVariant; mood?: FaceMood; size: number }) {
  return <PetFace look={useWornLook()?.code} variant={variant ?? "pebble"} mood={mood} size={size} />;
}

/** The looks made for the account, for the places where a face is chosen. */
export function useMyLooks(open: boolean): PetLook[] {
  const worn = useWornLook(), [all, setAll] = useState<PetLook[]>([]);
  useEffect(() => { if (!open) return; let on = true; void getPetLooks().then((shelf) => { if (on) setAll(shelf.looks); }, () => undefined); return () => { on = false; }; }, [open]);
  return worn && !all.some((look) => look.id === worn.id) ? [worn, ...all] : all;
}
/** Shown at once, taken back when the server says no. */
export async function putOnLook(look: PetLook) {
  const before = now;
  setWornLook(look);
  try { await actPet({ data: { action: "look-wear", id: look.id } }); } catch (error) { setWornLook(before); throw error; }
}
