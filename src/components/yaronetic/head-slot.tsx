import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Buttons of a section that stand in the header of the page. Where the program draws its own header they stay in the section, at its right edge. */
export function HeadSlot({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [inline, setInline] = useState(false);
  useEffect(() => {
    const own = document.documentElement.matches(".vv-native-bars, .vv-desktop-bars");
    setInline(own);
    if (!own) setSlot(document.getElementById("vv-head-slot"));
  }, []);
  if (inline) return <div className="flex justify-end px-3 pt-2">{children}</div>;
  return slot ? createPortal(children, slot) : null;
}
