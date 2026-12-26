import { appHas } from "./app-bridge";
import { localFile } from "./image-download";
import { officeKind } from "./files/office-preview";
import { documentKind } from "./files/document-kind";

export const isPage = (name: string) => /\.html?$/i.test(name);
/** Whether a file has something to look at: a document, a table, a page or a text. */
export const viewable = (name: string) => isPage(name) || Boolean(officeKind(name) || documentKind(name)) || (/\.zip$/i.test(name) && appHas("viewFile"));

/** Shows a file of this account in the viewer of the Android app. False: there is no such viewer here, the page shows it itself. */
export function nativeView(name: string, src: string): boolean {
  if (!appHas("viewFile") || localFile(src) || !src.startsWith("/api/")) return false;
  const url = new URL(src, location.origin);
  // The app follows no redirects to the servers of the disk: the site hands the bytes over.
  if (url.pathname.startsWith("/api/mega/")) url.searchParams.set("proxy", "1");
  return window.VvvionApp?.viewFile?.(url.href, name) === true;
}
/** The same for a page with everything around it: styles, scripts, pictures, other pages. */
export function nativeSite(name: string, entry: string | undefined, files: { path: string; url: string }[]): boolean {
  if (!appHas("viewSite") || !files.length || files.length > 300) return false;
  return window.VvvionApp?.viewSite?.(name, entry ?? "", files.map(({ path, url }) => {
    const full = new URL(url, location.origin);
    if (full.pathname.startsWith("/api/mega/")) full.searchParams.set("proxy", "1");
    return { path, url: full.href };
  })) === true;
}
