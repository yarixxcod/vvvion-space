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
    defaultErrorComponent: AppErrorComponent,
    defaultNotFoundComponent: NotFoundPage,
  });
}
