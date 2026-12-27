/**
 * Starea editorului, cu istoric pentru Anulează/Refă. Un pas din istoric = obiectele adăugate + versiunea
 * documentului din worker (după ștergeri sau operații pe pagini); Anulează cere worker-ului versiunea veche înapoi.
 */
import { useSyncExternalStore } from "react";
import type { Box, EraseWhat, Hex, Hit, Overlay, OverlayBody, PageInfo, Pt } from "./engine/types";

export type Tool =
  | "select" | "text" | "pen" | "marker" | "rect" | "ellipse" | "line" | "arrow"
  | "image" | "camera" | "signature" | "certsign" | "whiteout" | "eraser" | "remove" | "edittext" | "table" | "note";

export type Options = {
  color: Hex;
  width: number;
  size: number;
  bold: boolean;
  fill: boolean;
  brush: number;
  erase: EraseWhat;
  /** the size of the next table */
  tableRows: number;
  tableCols: number;
  tableSize: number;
};

type Step = { version: number; overlays: Overlay[]; pages: PageInfo[] };

export type State = {
  name: string | null;
  pages: PageInfo[];
  version: number;
  overlays: Overlay[];
  history: Step[];
  at: number;
  tool: Tool;
  opts: Options;
  selected: string | null;
  editing: string | null;
  zoom: number;
  busy: string | null;
  toast: string | null;
  /** pages ticked in the thumbnails for "Extract"; cleared whenever the pages change, so indices never go stale */
  picked: number[];
  /** the certificate-signing dialog: where the visible box goes, "invisible", or closed */
  certSign: { page: number; at: Pt } | "invisible" | null;
  /** a two-finger pinch/pan is in progress: page tools ignore the touches and drop what they started */
  gesture: boolean;
  /** the long-press / right-click menu of an added object */
  menu: { id: string; x: number; y: number } | null;
  /** the long-press menu on the page itself (add something here) */
  pageMenu: { page: number; at: Pt; x: number; y: number } | null;
  /** the table cell being typed in */
  cell: { id: string; r: number; c: number } | null;
  /** the document has AcroForm fields (offers form filling) */
  form: boolean;
  /** text search: the query, its hits and the current one; null = search bar closed */
  search: { query: string; hits: Hit[]; at: number } | null;
  /** a modal opened from the tools sheet / menus */
  dialog: "numbers" | "table" | null;
  /** the donation offer after a download (website only) */
  nudge: boolean;
};

const initial: State = {
  name: null,
  pages: [],
  version: 0,
  overlays: [],
  history: [],
  at: -1,
  tool: "select",
  opts: { color: "#1a1a1a", width: 3, size: 16, bold: false, fill: false, brush: 18, erase: { text: true, images: true, paths: true }, tableRows: 3, tableCols: 3, tableSize: 10 },
  selected: null,
  editing: null,
  zoom: 1,
  busy: null,
  toast: null,
  picked: [],
  certSign: null,
  gesture: false,
  menu: null,
  pageMenu: null,
  cell: null,
  form: false,
  search: null,
  dialog: null,
  nudge: false,
};

let state = initial;
const listeners = new Set<() => void>();

export function get(): State {
  return state;
}

export function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  listeners.forEach((l) => l());
}

/** Called after every change of the state. */
export function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => pick(state),
  );
}

/** Un pas nou în istoric (după orice schimbare); pașii de după „Anulează” se pierd, ca în orice editor. */
export function commit(patch: Partial<Pick<State, "overlays" | "pages" | "version">>) {
  set((s) => {
    const next = { overlays: patch.overlays ?? s.overlays, pages: patch.pages ?? s.pages, version: patch.version ?? s.version };
    const history = [...s.history.slice(0, s.at + 1), next].slice(-80);
    return { ...next, history, at: history.length - 1, picked: next.version === s.version ? s.picked : [] };
  });
}

let ids = 0;
export const newId = () => `o${Date.now().toString(36)}${(ids++).toString(36)}`;

export function addOverlay(page: number, body: OverlayBody): string {
  const id = newId();
  commit({ overlays: [...state.overlays, { ...body, id, page } as Overlay] });
  return id;
}

export function updateOverlay(id: string, patch: Partial<OverlayBody>, record = true) {
  const overlays = state.overlays.map((o) => (o.id === id ? ({ ...o, ...patch } as Overlay) : o));
  if (record) commit({ overlays });
  else set({ overlays });
}

export function removeOverlay(id: string) {
  commit({ overlays: state.overlays.filter((o) => o.id !== id) });
  set((s) => ({ selected: s.selected === id ? null : s.selected, editing: s.editing === id ? null : s.editing }));
}

export function toast(text: string) {
  set({ toast: text });
  window.setTimeout(() => {
    if (state.toast === text) set({ toast: null });
  }, 3200);
}

// ------------------------------------------------------------------------------- obiectele, la operații pe pagini

/** Mută un obiect cu (dx, dy). */
export function moved(o: Overlay, dx: number, dy: number): Overlay {
  const p = (q: Pt) => ({ x: q.x + dx, y: q.y + dy });
  const b = (q: Box) => ({ ...q, x: q.x + dx, y: q.y + dy });
  switch (o.kind) {
    case "ink":
    case "marker":
      return { ...o, points: o.points.map(p) };
    case "line":
    case "arrow":
      return { ...o, from: p(o.from), to: p(o.to) };
    case "text":
    case "note":
      return { ...o, at: p(o.at) };
    default:
      return { ...o, box: b(o.box) };
  }
}

/** Obiectele unei pagini rotite cu 90° (spre dreapta sau stânga): punctele urmează pagina. */
export function rotated(o: Overlay, delta: 90 | -90, page: PageInfo): Overlay {
  const { width: W, height: H } = page;
  const p = (q: Pt): Pt => (delta === 90 ? { x: H - q.y, y: q.x } : { x: q.y, y: W - q.x });
  const box = (q: Box): Box => {
    const a = p({ x: q.x, y: q.y }), c = p({ x: q.x + q.w, y: q.y + q.h });
    return { x: Math.min(a.x, c.x), y: Math.min(a.y, c.y), w: Math.abs(c.x - a.x), h: Math.abs(c.y - a.y) };
  };
  switch (o.kind) {
    case "ink":
    case "marker":
      return { ...o, points: o.points.map(p) };
    case "line":
    case "arrow":
      return { ...o, from: p(o.from), to: p(o.to) };
    case "text":
    case "note":
      return { ...o, at: p(o.at) };
    case "image":
    case "table": {
      // imaginea rămâne dreaptă: i se mută doar centrul
      const c = p({ x: o.box.x + o.box.w / 2, y: o.box.y + o.box.h / 2 });
      return { ...o, box: { ...o.box, x: c.x - o.box.w / 2, y: c.y - o.box.h / 2 } };
    }
    default:
      return { ...o, box: box(o.box) };
  }
}

/** Object menu actions: copy (slightly offset), delete, z-order, lock. Each is one Undo step. */
export function duplicateOverlay(id: string) {
  const o = state.overlays.find((x) => x.id === id);
  if (!o) return;
  const copy = { ...moved(o, 12, 12), id: newId(), locked: false } as Overlay;
  commit({ overlays: [...state.overlays, copy] });
  set({ selected: copy.id, menu: null });
}

export function reorderOverlay(id: string, dir: 1 | -1) {
  const list = state.overlays.slice();
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return;
  // within the same page only: that is the stacking the user sees
  let j = i + dir;
  while (j >= 0 && j < list.length && list[j].page !== list[i].page) j += dir;
  if (j < 0 || j >= list.length) { set({ menu: null }); return; }
  [list[i], list[j]] = [list[j], list[i]];
  commit({ overlays: list });
  set({ menu: null });
}

export function toggleLock(id: string) {
  commit({ overlays: state.overlays.map((o) => (o.id === id ? { ...o, locked: !o.locked } : o)) });
  set({ menu: null });
}
