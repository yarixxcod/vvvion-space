export type PostDraft = {
  value: string;
  files: File[];
  clips: { id: string; title: string }[];
  megas: { id: string; name: string }[];
};

export const EMPTY_POST_DRAFT: PostDraft = { value: "", files: [], clips: [], megas: [] };
type DraftSnapshot = Readonly<{ draft: PostDraft; publishing: boolean }>;
export const EMPTY_POST_SNAPSHOT: DraftSnapshot = { draft: EMPTY_POST_DRAFT, publishing: false };

/** One account's top-level feed draft per browsing context. No credentials,
 * file bytes, or user text are persisted to local/session storage. */
export function createPostDraftStore() {
  let owner: string | null = null;
  let snapshot = EMPTY_POST_SNAPSHOT;
  let attempt: { draft: PostDraft } | null = null;
  let scope = 0;
  const listeners = new Set<() => void>();
  function emit() {
    for (const listener of listeners) listener();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    activate(account: string | null) {
      if (account === owner) return;
      owner = account;
      snapshot = EMPTY_POST_SNAPSHOT;
      attempt = null;
      scope++;
      emit();
    },
    scope(account: string) { return account === owner ? scope : null; },
    read(account: string | undefined) {
      return account && account === owner ? snapshot : EMPTY_POST_SNAPSHOT;
    },
    update(account: string, expectedScope: number | null, change: (draft: PostDraft) => PostDraft) {
      if (account !== owner || expectedScope !== scope) return;
      const draft = change(snapshot.draft);
      if (draft === snapshot.draft) return;
      snapshot = { ...snapshot, draft };
      emit();
    },
    start(account: string, expectedScope: number | null, submitted: PostDraft) {
      if (account !== owner || expectedScope !== scope || attempt || submitted !== snapshot.draft) return null;
      attempt = { draft: submitted };
      snapshot = { draft: submitted, publishing: true };
      emit();
      return attempt;
    },
    finish(account: string, operation: { draft: PostDraft }, success: boolean) {
      if (account !== owner || operation !== attempt) return false;
      const clear = success && snapshot.draft === operation.draft;
      attempt = null;
      snapshot = { draft: clear ? EMPTY_POST_DRAFT : snapshot.draft, publishing: false };
      emit();
      return clear;
    },
  };
}

export const feedDraft = createPostDraftStore();
