/** What may become a moving photo of the profile. The server turns it into a short silent square clip. */
export const MOTION_BYTES = 30_000_000;
export const MOTION_SECONDS = 10;
const MOVES = /^(?:https:\/\/(?:www\.|rus\.)?vvvion\.space)?\/api\/avatar\/[\w-]{1,128}\?v=\d{13}1$/;

/** A still photo has the time of its saving in the address; a moving one has the same time and a 1 after it. Older apps see an ordinary photo. */
export const faceVersion = (at: number, moves: boolean) => `${at}${moves ? "1" : ""}`;
export const motionUrl = (image: string | null | undefined): string | null => image && MOVES.test(image) ? `${image}&play=1` : null;
export const maybeMoves = (file: { type: string; name?: string }) => /^(?:image\/gif|video\/(?:mp4|quicktime|webm|x-m4v))$/i.test(file.type) || (!file.type && /\.(?:gif|mp4|mov|webm)$/i.test(file.name ?? ""));
