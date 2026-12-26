import { lazy, Suspense, useSyncExternalStore } from "react";
import { photoNow, watchPhoto } from "@/lib/photo/edit";

const PhotoEditor = lazy(() => import("./photo-editor"));
const none = () => null;
export function PhotoEditorHost() {
  const ask = useSyncExternalStore(watchPhoto, photoNow, none);
  return ask ? <Suspense fallback={null}><PhotoEditor key={`${ask.file.name}:${ask.file.lastModified}`} ask={ask} /></Suspense> : null;
}
