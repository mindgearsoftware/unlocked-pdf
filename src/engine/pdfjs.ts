/**
 * PDF.js (Apache-2.0) for what it does best: drawing pages and reading their text with positions. It runs inside
 * our own worker (or in Node for the tests) with its "fake worker", so no second worker is started; fonts are
 * drawn as paths (no FontFace), so it works the same in a Web Worker and in Node.
 */
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

/** Loads PDF.js's data files: character maps ("cmap"), the fonts it draws non-embedded fonts with ("font"), its WebAssembly decoders ("wasm"). */
export type AssetLoader = (kind: "cmap" | "font" | "wasm", filename: string) => Promise<Uint8Array>;

let loader: AssetLoader | null = null;
export function configurePdfjs(l: AssetLoader) { loader = l; }

const KINDS = { cMapUrl: "cmap", standardFontDataUrl: "font", wasmUrl: "wasm" } as const;

/** PDF.js asks this for its data files; they come from wherever the loader says (our own server, or the disk in Node). */
class Assets {
  async fetch({ kind, filename }: { kind: keyof typeof KINDS; filename: string }): Promise<Uint8Array> {
    if (!loader) throw new Error("pdfjs assets not configured");
    return loader(KINDS[kind], filename);
  }
}

let workerReady: Promise<void> | null = null;
function fakeWorker(): Promise<void> {
  workerReady ??= (async () => {
    const g = globalThis as unknown as { pdfjsWorker?: unknown };
    if (!g.pdfjsWorker) g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  })();
  return workerReady;
}

const inWorker = typeof (globalThis as { document?: unknown }).document === "undefined" && typeof (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas !== "undefined";

/** Canvases for PDF.js inside a Web Worker (no DOM there). */
class OffscreenFactory {
  create(width: number, height: number) {
    const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
    return { canvas, context: canvas.getContext("2d", { willReadFrequently: true }) };
  }
  reset(cc: { canvas: OffscreenCanvas }, width: number, height: number) { cc.canvas.width = Math.max(1, width); cc.canvas.height = Math.max(1, height); }
  destroy(cc: { canvas: OffscreenCanvas | null; context: unknown }) { if (cc.canvas) { cc.canvas.width = 0; cc.canvas.height = 0; } cc.canvas = null; cc.context = null; }
  getNoAlphaContext(canvas: OffscreenCanvas) { return canvas.getContext("2d", { alpha: false }); }
}

/** SVG filters need a DOM: in the worker, transfer functions and the like are drawn without them. */
class NoFilters {
  addFilter() { return "none"; }
  addHCMFilter() { return "none"; }
  addAlphaFilter() { return "none"; }
  addLuminosityFilter() { return "none"; }
  addHighlightHCMFilter() { return "none"; }
  destroy() {}
}

export async function openPdfjs(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  await fakeWorker();
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    disableFontFace: true,
    useSystemFonts: false,
    fontExtraProperties: true,
    isEvalSupported: false,
    useWorkerFetch: false,
    verbosity: 0,
    cMapUrl: "assets/cmaps/", cMapPacked: true, standardFontDataUrl: "assets/fonts/", wasmUrl: "assets/wasm/",
    BinaryDataFactory: Assets,
    ...(inWorker ? { CanvasFactory: OffscreenFactory, FilterFactory: NoFilters, isOffscreenCanvasSupported: true, disableWorkerRendering: true } : {}),
  } as never);
  return task.promise;
}

export { pdfjs };
export type PDFDocumentProxy = Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
