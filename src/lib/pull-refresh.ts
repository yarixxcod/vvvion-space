/** Everything that keeps its own copy of server data may drop it here: a pull down means "show me what is there now". */
export const REFRESH_EVENT = "vvvion:refresh";
export const PULL_ENOUGH = 72;
const NEVER = "input,textarea,select,[contenteditable],video,canvas,iframe,[role=dialog],[role=slider],.vv-sheet,.vv-sheet-scrim,[data-no-pull]";

/** The finger moves further than the page: the pull gets heavier to the end. */
export const pullOf = (distance: number) => (distance <= 0 ? 0 : Math.round(132 * (1 - Math.exp(-distance / 190))));

/** Forge keeps unsaved work of its own, and a game has its own gestures. */
export const pullable = (path: string) => !/^\/(?:forge|play\/|login|oauth|connect-app)/.test(path);

/** A pull starts only where nothing above can still be scrolled, and never throws away what is being written. */
export function mayPull(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest(NEVER) || document.querySelector("[aria-modal=true]")) return false;
  for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) if (node.scrollTop > 0) return false;
  if ((document.scrollingElement?.scrollTop ?? 0) > 0) return false;
  return ![...document.querySelectorAll<HTMLTextAreaElement>("main textarea, form textarea, [data-circle] textarea")].some((field) => field.value.trim());
}
