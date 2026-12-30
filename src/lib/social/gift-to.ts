/** Who the gifts of the shop are being chosen for: set on the card of a person, read by the shop once. */
let wanted = "";

export function giftTo(handle: string) {
  wanted = handle;
}
export function wantedGift(): string {
  return wanted;
}
export function forgetGiftTo() {
  wanted = "";
}
