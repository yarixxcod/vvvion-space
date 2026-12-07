import { useCallback, useEffect, useRef, useState } from "react";
import { getAssistantName, saveAssistantName } from "@/lib/ai/assistant-name-remote";

type NameState = { account: string; value: string | null };

export function useAssistantName(account: string | null) {
  const [state, setState] = useState<NameState>();
  const currentAccount = useRef(account);
  currentAccount.current = account;
  const revision = useRef(0);
  const [loadedAccount, setLoadedAccount] = useState<string | null>(null);
  const saving = useRef<string | null>(null);

  useEffect(() => {
    if (!account) {
      setState(undefined);
      setLoadedAccount(null);
      return;
    }
    let disposed = false;
    const load = () => {
      if (saving.current === account) return;
      const request = ++revision.current;
      void getAssistantName({ data: account })
        .then(value => {
          if (!disposed && currentAccount.current === account && request === revision.current) {
            setState({ account, value });
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (!disposed && currentAccount.current === account && request === revision.current) {
            setLoadedAccount(account);
          }
        });
    };
    load();
    const refresh = () => load();
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      window.removeEventListener("focus", refresh);
    };
  }, [account]);

  const save = useCallback(async (name: string) => {
    if (!account || currentAccount.current !== account || saving.current === account) throw new Error("Session unavailable");
    revision.current++;
    saving.current = account;
    try {
      const value = await saveAssistantName({ data: { account, name } });
      if (currentAccount.current === account) {
        setState({ account, value });
        setLoadedAccount(account);
      }
    } finally {
      if (saving.current === account) saving.current = null;
    }
  }, [account]);

  return {
    value: account && state?.account === account ? state.value : null,
    loading: !!account && loadedAccount !== account,
    save,
  };
}
