/** Whether the "no ads" subscription is active; ads start or stop when it changes. */
const listeners = new Set<() => void>();
let free = false;

export const adFree = () => free;
export function subscribeAdFree(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export function setAdFree(v: boolean) {
  if (v === free) return;
  free = v;
  listeners.forEach((l) => l());
}
