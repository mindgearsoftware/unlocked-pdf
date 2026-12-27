// Reading PDFs back in the browser tests, without the app's engine: text with PDF.js, pictures of pages with
// PDF.js on @napi-rs/canvas, annotations and fields with pdf-lib, and every stream decompressed for leftovers.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const KINDS = { cMapUrl: "cmaps", standardFontDataUrl: "standard_fonts", wasmUrl: "wasm" };
class Assets {
  async fetch({ kind, filename }) {
    const dir = KINDS[kind];
    const path = dir === "standard_fonts" && filename.startsWith("Liberation")
      ? join(root, "public/fonts/liberation", filename) : join(root, "node_modules/pdfjs-dist", dir, filename);
    return new Uint8Array(readFileSync(path));
  }
}

globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");

export async function open(bytes) {
  return pdfjs.getDocument({
    data: new Uint8Array(bytes).slice(), disableFontFace: true, isEvalSupported: false, useWorkerFetch: false, verbosity: 0,
    cMapUrl: "c/", cMapPacked: true, standardFontDataUrl: "f/", wasmUrl: "w/", BinaryDataFactory: Assets,
  }).promise;
}

/** Text per page, items joined as PDF.js puts them (a space where it says there is one, a newline at line ends). */
export async function texts(bytes) {
  const doc = await open(bytes);
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((it) => it.str + (it.hasEOL ? "\n" : "")).join(""));
  }
  await doc.loadingTask.destroy();
  return out;
}

export async function pageCount(bytes) {
  return (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
}

/** A page as RGBA pixels and as a PNG. */
export async function render(bytes, index = 0, scale = 1) {
  const doc = await open(bytes);
  const page = await doc.getPage(index + 1);
  const viewport = page.getViewport({ scale });
  const cc = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
  cc.context.fillStyle = "#fff";
  cc.context.fillRect(0, 0, cc.canvas.width, cc.canvas.height);
  await page.render({ canvas: cc.canvas, canvasContext: cc.context, viewport }).promise;
  const img = cc.context.getImageData(0, 0, cc.canvas.width, cc.canvas.height);
  const png = cc.canvas.toBuffer("image/png");
  await doc.loadingTask.destroy();
  return { width: img.width, height: img.height, pixels: img.data, png };
}

/** Annotations (subtype: contents), fields (name=value) per page, and how many signatures. */
export async function inspect(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  const t = await texts(bytes);
  const fields = doc.getForm().getFields();
  const perPage = doc.getPages().map((p, i) => {
    const annots = p.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    const list = [];
    for (let k = 0; k < (annots?.size() ?? 0); k++) {
      const a = annots.lookup(k, PDFDict);
      const sub = a.get(PDFName.of("Subtype"))?.toString().slice(1);
      const c = a.lookup(PDFName.of("Contents"));
      list.push(`${sub}: ${c?.decodeText?.() ?? ""}`);
    }
    return {
      text: t[i].replace(/\s+/g, " ").trim().slice(0, 400),
      annotations: list,
      fields: fields.filter((f) => f.acroField.getWidgets().some((w) => w.P() === p.ref)).map((f) => {
        const v = "getText" in f ? f.getText() : "isChecked" in f ? f.isChecked() : "getSelected" in f ? f.getSelected() : "";
        return `${f.getName()}=${v ?? ""}`;
      }),
    };
  });
  return { pages: doc.getPageCount(), signatures: (Buffer.from(bytes).toString("latin1").match(/\/ByteRange\s*\[/g) ?? []).length, perPage };
}

/** The whole file with every Flate stream inflated, as Latin-1 text. */
export function raw(bytes) {
  const src = Buffer.from(bytes);
  const parts = [src.toString("latin1")];
  let at = 0;
  for (;;) {
    const s = src.indexOf("stream", at);
    if (s < 0) break;
    let start = s + 6;
    if (src[start] === 13) start++;
    if (src[start] === 10) start++;
    const e = src.indexOf("endstream", start);
    if (e < 0) break;
    try { parts.push(inflateSync(src.subarray(start, e)).toString("latin1")); } catch { /* not Flate */ }
    at = e + 9;
  }
  return parts.join("\n");
}

/** The boxes of filled paths on a page, in PDF space (for "the rectangle is gone"). */
export async function filledBoxes(bytes, index = 0) {
  const doc = await open(bytes);
  const page = await doc.getPage(index + 1);
  const ops = await page.getOperatorList();
  const out = [];
  const OPS = pdfjs.OPS;
  for (let i = 0; i < ops.fnArray.length; i++) {
    if (ops.fnArray[i] !== OPS.constructPath) continue;
    const [paintOp, , minMax] = ops.argsArray[i];
    if (minMax && [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke].includes(paintOp)) out.push(Array.from(minMax));
  }
  await doc.loadingTask.destroy();
  return out;
}
