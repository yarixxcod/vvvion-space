/** The pet lives in one layer over the site; any button can call it. */
export function openPet() { window.dispatchEvent(new Event("vv-open-pet")); }
