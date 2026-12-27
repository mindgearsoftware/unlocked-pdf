/**
 * What the editor tells the outside world: a document was opened or saved, an action finished (a natural break).
 * The website has no listeners; the Android app uses them for recent documents and for when ads may show.
 */
export type EditorEvent =
  | { type: "opened"; name: string; bytes: Uint8Array }
  | { type: "saved"; name: string; bytes: Uint8Array }
  | { type: "break"; what: "save" | "extract" | "sign" | "merge" };

const listeners = new Set<(e: EditorEvent) => void>();

export function onEditor(l: (e: EditorEvent) => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export const listening = () => listeners.size > 0;
export function emit(e: EditorEvent) { listeners.forEach((l) => { try { l(e); } catch { /* a listener never breaks the editor */ } }); }
