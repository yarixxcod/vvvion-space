type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem"> &
  Partial<Pick<Storage, "length" | "key">>;

const PREFIX = "vv-draft-v2:";
const LEGACY = "vv-draft-v1:";
export const CHAT_DRAFT_MAX_LENGTH = 48_000;
const segment = (value: string | null) => value === null ? "-" : "+" + encodeURIComponent(value);
const ownerPrefix = (owner: string | null) => PREFIX + segment(owner) + ":";
const focusKey = (owner: string | null) => ownerPrefix(owner) + "focus";

export function draftKey(owner: string | null, chat: string | null) {
  return ownerPrefix(owner) + segment(chat);
}

export function boundDraft(text: string) {
  return text.slice(0, CHAT_DRAFT_MAX_LENGTH);
}

// The old guest slot could be written while the session was still loading;
// it cannot reliably be attributed to a guest. Do not surface it in the new
// partition. Signed-in slots had an explicit owner and can still be restored.
function ownedLegacyKey(owner: string | null, chat: string | null) {
  if (!owner || owner === "guest" || chat === "new") return null;
  return LEGACY + encodeURIComponent(owner) + ":" + encodeURIComponent(chat ?? "new");
}

export function readDraft(owner: string | null, chat: string | null, storage?: StorageLike): string {
  try {
    const target = storage ?? localStorage;
    const text = target.getItem(draftKey(owner, chat));
    const old = ownedLegacyKey(owner, chat);
    return boundDraft(text ?? (old ? target.getItem(old) : null) ?? "");
  } catch {
    return "";
  }
}

export function readDraftFocus(owner: string | null, storage?: StorageLike): string | null | undefined {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(focusKey(owner));
    if (raw === null) return undefined;
    const selected: unknown = JSON.parse(raw);
    if (selected !== null && (typeof selected !== "string" || !selected || selected.length > 256)) return undefined;
    return readDraft(owner, selected, target) ? selected : undefined;
  } catch {
    return undefined;
  }
}

export function focusDraft(owner: string | null, chat: string | null, storage?: StorageLike) {
  try {
    const target = storage ?? localStorage;
    const focus = focusKey(owner);
    const location = JSON.stringify(chat);
    if (target.getItem(focus) !== location && readDraft(owner, chat, target)) target.setItem(focus, location);
  } catch { /* the draft text may still be stored when the pointer cannot be */ }
}

export function writeDraft(owner: string | null, chat: string | null, text: string, storage?: StorageLike): boolean {
  try {
    const target = storage ?? localStorage;
    const key = draftKey(owner, chat);
    if (text) target.setItem(key, boundDraft(text));
    else target.removeItem(key);
    const old = ownedLegacyKey(owner, chat);
    if (old) target.removeItem(old);
    const focus = focusKey(owner);
    const location = JSON.stringify(chat);
    const current = target.getItem(focus);
    if (text && current !== location) target.setItem(focus, location);
    if (!text && current === location) target.removeItem(focus);
    return true;
  } catch {
    return false;
  }
}

/** Prefer a linked chat over a saved composer; only resume an accessible id. */
export function resumeDraftContext(
  owner: string | null,
  chats: readonly { id: string }[],
  linkedId?: string,
  storage?: StorageLike,
): string | null | undefined {
  if (linkedId && chats.some(({ id }) => id === linkedId)) return undefined;
  const selected = readDraftFocus(owner, storage);
  return selected === null || chats.some(({ id }) => id === selected) ? selected : undefined;
}

/** A stale turn must not remove text edited in the meantime or another scope. */
export function clearDraftIfUnchanged(
  owner: string | null, chat: string | null, submitted: string, storage?: StorageLike,
) {
  return Boolean(submitted) && readDraft(owner, chat, storage) === submitted &&
    writeDraft(owner, chat, "", storage);
}

export function clearOwnerDrafts(owner: string | null, storage?: StorageLike) {
  try {
    const target = storage ?? localStorage;
    const prefix = ownerPrefix(owner);
    const legacy = owner && owner !== "guest" ? LEGACY + encodeURIComponent(owner) + ":" : null;
    if (!target.key || target.length === undefined) return;
    for (let i = target.length - 1; i >= 0; i--) {
      const key = target.key(i);
      if (key?.startsWith(prefix) || (legacy && key?.startsWith(legacy))) target.removeItem(key);
    }
  } catch { /* storage disabled */ }
}
