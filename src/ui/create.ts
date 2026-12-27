/** Creating objects at a point of a page: shared by the tools and the long-press page menu. */
import { newTable } from "../engine/content";
import { LINE_HEIGHT, type Overlay, type Pt } from "../engine/types";
import { addOverlay, get, newId, set } from "../store";

/** An empty text box, already being typed in; it enters the history only once something is written. */
export function startText(page: number, p: Pt) {
  const { opts } = get();
  const id = newId();
  const o: Overlay = { id, page, kind: "text", at: { x: p.x, y: p.y - (opts.size * LINE_HEIGHT) / 2 }, text: "", size: opts.size, color: opts.color, bold: opts.bold };
  set((s) => ({ overlays: [...s.overlays, o], selected: id, editing: id }));
}

/** A sticky note at the point, opened for typing. */
export function startNote(page: number, p: Pt) {
  const id = addOverlay(page, { kind: "note", at: { x: p.x - 10, y: p.y - 10 }, text: "", color: "#d9a520" });
  set({ selected: id, editing: id, tool: "select" });
}

/**
 * A table: the dragged box, or a default size centred on the tap, kept inside the page. The first cell opens for
 * typing.
 */
export function placeTable(page: number, p: Pt, dragged?: { x: number; y: number; w: number; h: number }) {
  const { opts, pages } = get();
  const info = pages[page];
  const rows = opts.tableRows, cols = opts.tableCols;
  const rowH = Math.max(18, opts.tableSize * LINE_HEIGHT + 8);
  let box = dragged && dragged.w > 24 && dragged.h > 16 ? dragged : null;
  if (!box) {
    const w = Math.min(info.width - 40, Math.max(180, cols * 90));
    const h = rows * rowH;
    box = { x: Math.max(20, Math.min(info.width - w - 20, p.x - w / 2)), y: Math.max(20, Math.min(info.height - h - 20, p.y - h / 2)), w, h };
  }
  const id = addOverlay(page, newTable(box, rows, cols, opts.tableSize, opts.color === "#1a1a1a" ? "#1a1a1a" : opts.color));
  set({ selected: id, tool: "select", cell: { id, r: 0, c: 0 } });
}
