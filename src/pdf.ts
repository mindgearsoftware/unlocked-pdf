/** Clientul worker-ului: fiecare cerere e o promisiune. Cererile se execută în ordinea trimiterii. */
import type { Request } from "./worker";
import type { Component, Field, Hit, PageInfo } from "./engine/types";

/** `form`: only on open, whether the document has fillable fields. */
export type DocState = { pages: PageInfo[]; version: number; form?: boolean };
export type Rendered = { width: number; height: number; pixels: Uint8ClampedArray };

type Pending = { ok: (v: unknown) => void; fail: (e: Error) => void };

class Pdf {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private next = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.ok) p.ok(ev.data.result);
      else p.fail(new Error(ev.data.error));
    };
  }

  private call<T>(req: Request, transfer: Transferable[] = []): Promise<T> {
    const id = this.next++;
    return new Promise<T>((ok, fail) => {
      this.pending.set(id, { ok: ok as (v: unknown) => void, fail });
      this.worker.postMessage({ id, req }, transfer);
    });
  }

  open = (bytes: Uint8Array) => this.call<DocState>({ type: "open", bytes }, [bytes.buffer]);
  render = (page: number, scale: number) => this.call<Rendered>({ type: "render", page, scale });
  components = (page: number) => this.call<Component[]>({ type: "components", page });
  erase = (r: Extract<Request, { type: "erase" }>) => this.call<null>(r);
  eraseComponent = (page: number, component: Component) => this.call<DocState>({ type: "eraseComponent", page, component });
  commit = () => this.call<DocState>({ type: "commit" });
  restore = (version: number) => this.call<DocState>({ type: "restore", version });
  deletePage = (page: number) => this.call<DocState>({ type: "deletePage", page });
  rotatePage = (page: number, delta: 90 | -90) => this.call<DocState>({ type: "rotatePage", page, delta });
  movePage = (from: number, to: number) => this.call<DocState>({ type: "movePage", from, to });
  insertBlank = (at: number, width: number, height: number) => this.call<DocState>({ type: "insertBlank", at, width, height });
  merge = (bytes: Uint8Array) => this.call<DocState>({ type: "merge", bytes }, [bytes.buffer]);
  fromImages = (images: Uint8Array[]) => this.call<DocState>({ type: "images", images, append: false }, images.map((i) => i.buffer));
  appendImages = (images: Uint8Array[]) => this.call<DocState>({ type: "images", images, append: true }, images.map((i) => i.buffer));
  extract = (pages: number[], overlays: Extract<Request, { type: "extract" }>["overlays"]) =>
    this.call<Uint8Array>({ type: "extract", pages, overlays });
  pdfRect = (page: number, box: import("./engine/types").Box) => this.call<[number, number, number, number]>({ type: "pdfRect", page, box });
  search = (query: string) => this.call<Hit[]>({ type: "search", query });
  fields = (page: number) => this.call<Field[]>({ type: "fields", page });
  setField = (page: number, widget: number, value: string | boolean) => this.call<DocState>({ type: "setField", page, widget, value });
  /** The browser font made from a PDF font (for editing a line in its own font); no data when it cannot be made. */
  font = (key: string) => this.call<{ family: string; data?: Uint8Array; std?: string }>({ type: "font", key });
  exportPdf = (overlays: Extract<Request, { type: "export" }>["overlays"]) => this.call<Uint8Array>({ type: "export", overlays });
}

export const pdf = new Pdf();
