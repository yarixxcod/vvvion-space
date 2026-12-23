import { ViewportLoader } from "@/components/yaronetic/page-loader";
import { createRouter } from "@tanstack/react-router";
import { AppErrorComponent, NotFoundPage } from "@/lib/error-component";
import { previewPathRewrite } from "@/lib/preview-path-prefix";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    rewrite: previewPathRewrite(),
    defaultPendingComponent: ViewportLoader,
    // Show the loader soon, and never for a single blink.
    defaultPendingMs: 250,
    defaultPendingMinMs: 300,
    defaultErrorComponent: AppErrorComponent,
    defaultNotFoundComponent: NotFoundPage,
  });
}
