import { lazy, Suspense, useEffect, useState } from "react";

const MusicDock = lazy(() => import("./music-dock").then((module) => ({ default: module.MusicDock })));

/** The player belongs to the whole site: a song started in Storage has its controls there too, and goes on from page to page. */
export function MusicDockHost() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <Suspense><MusicDock /></Suspense> : null;
}
