import { lazy, Suspense, useEffect, useState } from "react";
import { useCurrentUser } from "@/lib/auth/use-current-user";

const PetHome = lazy(() => import("./pet-home").then((mod) => ({ default: mod.PetHome })));

/** Nothing of the pet is loaded until someone opens it. */
export function PetHost() {
  const user = useCurrentUser();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("vv-open-pet", show);
    return () => window.removeEventListener("vv-open-pet", show);
  }, []);
  useEffect(() => setOpen(false), [user?.id]);
  return open && user ? <Suspense fallback={null}><PetHome onClose={() => setOpen(false)} /></Suspense> : null;
}
