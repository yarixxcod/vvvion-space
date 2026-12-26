/** Asks the photo editor for a picture. The editor itself is loaded only when it is first needed. */
export type PhotoAsk = { file: File; square?: boolean; /** The longest side of the result. */ most?: number; done: (file: File | null) => void };
let asked: PhotoAsk | null = null;
const listeners = new Set<() => void>();
const show = (next: PhotoAsk | null) => { asked = next; for (const go of listeners) go(); };
export const watchPhoto = (go: () => void) => { listeners.add(go); return () => { listeners.delete(go); }; };
export const photoNow = () => asked;

export const editable = (file: { type: string }) => /^image\/(?:jpeg|png|webp)$/.test(file.type);
/** The edited picture, or null when the person changed their mind. */
export function editPhoto(file: File, options: { square?: boolean; most?: number } = {}): Promise<File | null> {
  return new Promise((resolve) => {
    asked?.done(null);
    show({ file, ...options, done: (result) => { if (asked?.file === file) show(null); resolve(result); } });
  });
}
