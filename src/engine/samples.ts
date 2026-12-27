/**
 * Test PDFs made in the tests, from raw content streams (pdf-lib only writes the file): exactly the operators a case
 * needs. Plus small image encoders (PNG by hand, JPEG with jpeg-js) for the image cases.
 */
import { crc32, deflateSync } from "node:zlib";
import jpeg from "jpeg-js";
import { PDFDict, PDFDocument, PDFName, PDFRef } from "pdf-lib";

export type PageSpec = {
  content: string;
  rotate?: number;
  size?: [number, number];
  /** extra resources: name → object (built with the doc's context) */
  res?: (doc: PDFDocument) => Record<string, Record<string, PDFRef | PDFDict>>;
  annots?: (doc: PDFDocument) => PDFRef[];
};

/** Helvetica (WinAnsi, not embedded) as /Helv, Times-Roman as /Tim, on every page. */
export async function makePdf(pages: PageSpec[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const helv = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const tim = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Times-Roman", Encoding: "WinAnsiEncoding" }));
  for (const spec of pages) {
    const page = doc.addPage(spec.size ?? [595, 842]);
    const extra = spec.res?.(doc) ?? {};
    const res: Record<string, Record<string, PDFRef | PDFDict>> = { Font: { Helv: helv, Tim: tim, ...(extra.Font ?? {}) } };
    for (const [k, v] of Object.entries(extra)) if (k !== "Font") res[k] = v;
    page.node.set(PDFName.of("Resources"), ctx.obj(res));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(spec.content)));
    if (spec.rotate) page.node.set(PDFName.of("Rotate"), ctx.obj(spec.rotate));
    if (spec.annots) page.node.set(PDFName.of("Annots"), ctx.obj(spec.annots(doc)));
  }
  return doc.save({ useObjectStreams: false });
}

/** A w×h RGB picture: left half red, right half blue (or a function of x, y). */
export function picture(w: number, h: number, f?: (x: number, y: number) => [number, number, number]): Uint8Array {
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = f ? f(x, y) : x < w / 2 ? [255, 0, 0] : [0, 0, 255];
    out.set(c, (y * w + x) * 3);
  }
  return out;
}

export function png(w: number, h: number, rgb = picture(w, h)): Uint8Array {
  const raw = new Uint8Array((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, "latin1");
    Buffer.from(data).copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0))]));
}

export function jpg(w: number, h: number, quality = 90, rgb = picture(w, h)): Uint8Array {
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = rgb[i * 3]; data[i * 4 + 1] = rgb[i * 3 + 1]; data[i * 4 + 2] = rgb[i * 3 + 2]; data[i * 4 + 3] = 255; }
  return new Uint8Array(jpeg.encode({ data, width: w, height: h }, quality).data);
}

export type Raster = { width: number; height: number; pixels: Uint8ClampedArray };
export const px = (r: Raster, x: number, y: number) => Array.from(r.pixels.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 3));
export const near = (a: number[], b: number[], tol = 40) => a.every((v, i) => Math.abs(v - b[i]) < tol);

/** How many pixels of a region differ between two renderings (by more than `tol` in any channel). */
export function diff(a: Raster, b: Raster, box?: { x: number; y: number; w: number; h: number }, tol = 24): number {
  const r = box ?? { x: 0, y: 0, w: Math.min(a.width, b.width), h: Math.min(a.height, b.height) };
  let n = 0;
  for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(a.height, b.height, Math.ceil(r.y + r.h)); y++)
    for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(a.width, b.width, Math.ceil(r.x + r.w)); x++) {
      const i = (y * a.width + x) * 4, j = (y * b.width + x) * 4;
      if (Math.abs(a.pixels[i] - b.pixels[j]) > tol || Math.abs(a.pixels[i + 1] - b.pixels[j + 1]) > tol || Math.abs(a.pixels[i + 2] - b.pixels[j + 2]) > tol) n++;
    }
  return n;
}

/** Dark pixels in a region. */
export function ink(r: Raster, box: { x: number; y: number; w: number; h: number }): number {
  let n = 0;
  for (let y = Math.floor(box.y); y < Math.ceil(box.y + box.h); y++) for (let x = Math.floor(box.x); x < Math.ceil(box.x + box.w); x++) {
    const i = (y * r.width + x) * 4;
    if (r.pixels[i] + r.pixels[i + 1] + r.pixels[i + 2] < 384) n++;
  }
  return n;
}
