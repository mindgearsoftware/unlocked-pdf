/** Operațiile care trec prin worker și apoi schimbă starea (cu pas în istoric). */
import { pdf, type DocState } from "./pdf";
import { commit, get, newId, rotated, set, toast } from "./store";
import { LINE_HEIGHT, type Box, type Component, type Overlay, type Pt } from "./engine/types";
import { locale, t, tError } from "./i18n";
import { emit, listening } from "./events";
import { pageNumbers, type NumberOptions } from "./numbering";
import { nudgeDue } from "./nudge";

async function busy<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  set({ busy: label });
  try {
    return await fn();
  } catch (e) {
    toast(tError(e instanceof Error ? e.message : String(e)));
    return undefined;
  } finally {
    set({ busy: null });
  }
}

const bytesOf = async (f: File) => new Uint8Array(await f.arrayBuffer());

export async function openFile(f: File) {
  await openBytes(f.name, await bytesOf(f));
}

/** Opens PDF bytes (a picked file, a shared file, a recent document). */
export async function openBytes(fileName: string, bytes: Uint8Array) {
  const name = fileName.replace(/\.pdf$/i, "");
  // the bytes are handed over to the worker; whoever keeps recent documents gets a copy first
  const copy = listening() ? bytes.slice() : null;
  const d = await busy(t("busy.opening"), () => pdf.open(bytes));
  if (!d) return false;
  start(name, d);
  if (copy) emit({ type: "opened", name, bytes: copy });
  if (d.form) toast(t("toast.form"));
  return true;
}

/** A fresh document in the editor, with its first history step. */
function start(name: string, d: DocState) {
  set({
    name,
    pages: d.pages,
    version: d.version,
    overlays: [],
    history: [{ version: d.version, overlays: [], pages: d.pages }],
    at: 0,
    selected: null,
    editing: null,
    tool: "select",
    picked: [],
    form: Boolean(d.form),
    search: null,
    cell: null,
    menu: null,
    pageMenu: null,
  });
}

export async function mergeFile(f: File) {
  const d = await busy(t("busy.merging"), async () => pdf.merge(await bytesOf(f)));
  if (d) {
    commit(d);
    toast(t("toast.merged", { name: f.name }));
    emit({ type: "break", what: "merge" });
  }
}

const readAll = (fs: File[]) => Promise.all(fs.map(bytesOf));

/** Images to PDF: each JPG/PNG becomes one page of a new document, opened in the editor. */
export async function imagesToPdf(fs: File[]) {
  const d = await busy(t("busy.images"), async () => pdf.fromImages(await readAll(fs)));
  if (d) start(fs[0].name.replace(/\.(png|jpe?g)$/i, ""), d);
}

/** The same, appended as new pages at the end of the open document. */
export async function addImages(fs: File[]) {
  const d = await busy(t("busy.images"), async () => pdf.appendImages(await readAll(fs)));
  if (d) {
    commit(d);
    toast(t("toast.imagesAdded", { n: fs.length }));
  }
}

/** Anulează/Refă: obiectele vin din pasul ales; documentul, dacă era altă versiune, din worker. */
async function goTo(at: number) {
  const s = get();
  const step = s.history[at];
  if (!step) return;
  if (step.version !== s.version) {
    const d = await busy("", () => pdf.restore(step.version));
    if (!d) return;
  }
  set({ at, overlays: step.overlays, pages: step.pages, version: step.version, selected: null, editing: null, picked: [], cell: null });
}

export const undo = () => goTo(get().at - 1);
export const redo = () => goTo(get().at + 1);

function apply(d: DocState | undefined, overlays: Overlay[]) {
  if (d) commit({ ...d, overlays });
}

export async function deletePage(i: number) {
  const d = await busy("", () => pdf.deletePage(i));
  const overlays = get().overlays.filter((o) => o.page !== i).map((o) => (o.page > i ? { ...o, page: o.page - 1 } : o));
  apply(d, overlays);
}

export async function rotatePage(i: number, delta: 90 | -90) {
  const before = get().pages[i];
  const d = await busy("", () => pdf.rotatePage(i, delta));
  apply(d, get().overlays.map((o) => (o.page === i ? rotated(o, delta, before) : o)));
}

export async function movePage(from: number, to: number) {
  if (from === to) return;
  const d = await busy("", () => pdf.movePage(from, to));
  const map = (p: number) => {
    if (p === from) return to;
    if (from < to && p > from && p <= to) return p - 1;
    if (from > to && p >= to && p < from) return p + 1;
    return p;
  };
  apply(d, get().overlays.map((o) => ({ ...o, page: map(o.page) })));
}

export async function insertBlank(at: number) {
  const ref = get().pages[Math.max(0, at - 1)] ?? { width: 595, height: 842 };
  const d = await busy("", () => pdf.insertBlank(at, ref.width, ref.height));
  apply(d, get().overlays.map((o) => (o.page >= at ? { ...o, page: o.page + 1 } : o)));
}

/** O bucată de trăsătură a radierei: se aplică pe loc (pagina se redesenează), fără pas în istoric încă. */
export const eraseLive = (page: number, rects: Box[]) => pdf.erase({ type: "erase", page, rects, what: get().opts.erase });

/** Sfârșitul trăsăturii: un singur pas în istoric pentru toată trăsătura. */
export async function eraseDone() {
  const d = await busy("", () => pdf.commit());
  if (d) commit(d);
}

export async function removeComponent(page: number, c: Component) {
  const d = await busy("", () => pdf.eraseComponent(page, c));
  if (d) commit(d);
}

export async function download() {
  const s = get();
  const bytes = await busy(t("busy.preparing"), () => pdf.exportPdf(s.overlays));
  if (!bytes) return;
  const name = t("file.edited", { name: s.name ?? "document" });
  if (listening()) emit({ type: "saved", name: s.name ?? "document", bytes: bytes.slice() });
  if (await save(bytes, name, "toast.downloaded")) emit({ type: "break", what: "save" });
}

/** Split / extract: the chosen pages (with everything added on them) as a new PDF; the document stays as it is. */
export async function extractPages(pages: number[]) {
  const s = get();
  const sorted = [...pages].sort((a, b) => a - b);
  const bytes = await busy(t("busy.extracting"), () => pdf.extract(sorted, s.overlays));
  if (!bytes) return;
  if (await save(bytes, t("file.pages", { name: s.name ?? "document", list: ranges(sorted) }), "toast.extracted")) emit({ type: "break", what: "extract" });
}

/** Page numbers for a file name, compressed: [0,1,2,4] → "1-3, 5". */
export function ranges(pages: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(j > i ? `${pages[i] + 1}-${pages[j] + 1}` : `${pages[i] + 1}`);
    i = j;
  }
  return out.join(", ");
}

export type Signed = { name: string; date: string; where: string | null };

/**
 * Signs the document as it is now (with everything added on it) and saves the signed copy as a new file. The open
 * document stays unsigned, because any later edit would break the signature. Errors carry an i18n key.
 */
export async function signWithCertificate(p12: Uint8Array, password: string, place: { page: number; at: Pt } | null): Promise<Signed> {
  set({ busy: t("busy.signing") });
  try {
    // forge and pdf-lib are only loaded when someone signs
    const { readCertificate, signPdf } = await import("./engine/sign");
    const cert = readCertificate(p12, password);
    const s = get();
    const now = new Date();
    const date = now.toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
    const stamp: Overlay[] = [];
    let visible: { page: number; rect: [number, number, number, number] } | undefined;
    if (place) {
      const page = place.page;
      const info = s.pages[page];
      const line1 = t("cert.stamp1", { name: cert.name });
      const line2 = t("cert.stamp2", { date });
      const w = Math.min(info.width - 8, Math.max(170, Math.max(line1.length * 5.2, line2.length * 4.6) + 18));
      const h = 16 + 17 * LINE_HEIGHT;
      const x = Math.max(4, Math.min(info.width - w - 4, place.at.x - w / 2));
      const y = Math.max(4, Math.min(info.height - h - 4, place.at.y - h / 2));
      const box = { x, y, w, h };
      stamp.push(
        { id: "cert-box", page, kind: "rect", box, color: "#1f5f5b", width: 0.75, fill: null },
        { id: "cert-1", page, kind: "text", at: { x: x + 8, y: y + 6 }, text: line1, size: 9, color: "#1f3b3a", bold: true },
        { id: "cert-2", page, kind: "text", at: { x: x + 8, y: y + 8 + 9 * LINE_HEIGHT }, text: line2, size: 8, color: "#3d4f4e", bold: false },
      );
      visible = { page, rect: await pdf.pdfRect(page, box) };
    }
    const bytes = await pdf.exportPdf([...s.overlays, ...stamp]);
    const signed = await signPdf(bytes, cert, { visible, date: now });
    const where = await saver(signed, `${t("file.signed", { name: s.name ?? "document" })}.pdf`);
    emit({ type: "break", what: "sign" });
    if (!where && nudgeDue()) set({ nudge: true });
    return { name: cert.name, date, where };
  } catch (e) {
    throw new Error(tError(e instanceof Error ? e.message : String(e)));
  } finally {
    set({ busy: null });
  }
}

/** Writes a finished file and returns where it went (null = a browser download, location unknown). */
export type Saver = (bytes: Uint8Array, fileName: string) => Promise<string | null>;

let saver: Saver = async (bytes, fileName) => {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return null;
};

/** The Android app swaps the browser download (which does nothing in a WebView) for a real file. */
export function setSaver(s: Saver) { saver = s; }

async function save(bytes: Uint8Array, name: string, done: "toast.downloaded" | "toast.extracted"): Promise<boolean> {
  try {
    const where = await saver(bytes, `${name}.pdf`);
    toast(where ? t("app.saved", { file: where }) : t(done));
    if (!where && nudgeDue()) set({ nudge: true });
    return true;
  } catch (e) {
    toast(t("app.saveFailed", { error: e instanceof Error ? e.message : String(e) }));
    return false;
  }
}

// ------------------------------------------------------------------------------------------------- forms

/** Fills a form field; one Undo step (the document gets a new version). */
export async function setField(page: number, widget: number, value: string | boolean) {
  const d = await busy("", () => pdf.setField(page, widget, value));
  if (d) commit(d);
}

// ------------------------------------------------------------------------------------------------ search

export async function search(query: string) {
  const q = query.trim();
  if (!q) { set({ search: { query, hits: [], at: 0 } }); return; }
  const hits = await pdf.search(q).catch(() => []);
  // a newer query may have been typed meanwhile
  if (get().search && get().search!.query !== query) return;
  set({ search: { query, hits, at: 0 } });
}

export function searchStep(dir: 1 | -1) {
  const s = get().search;
  if (!s || !s.hits.length) return;
  set({ search: { ...s, at: (s.at + dir + s.hits.length) % s.hits.length } });
}

// ------------------------------------------------------------------------------------------ page numbers

/** Adds a page number on every page (as text objects, so they stay editable); one Undo step. */
export function numberPages(o: NumberOptions, measure: (text: string, size: number) => number) {
  const s = get();
  const words = { page: t("numbers.wordPage"), pageOf: t("numbers.wordPageOf") };
  const added = pageNumbers(s.pages, o, words, measure).map(({ page, body }) => ({ ...body, id: newId(), page }) as Overlay);
  commit({ overlays: [...s.overlays, ...added] });
  toast(t("toast.numbered", { n: added.length }));
}
