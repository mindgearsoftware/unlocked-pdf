/**
 * Images for redaction: decoding the samples of an image XObject or inline image (Flate, LZW, RunLength, ASCII
 * filters with PNG/TIFF predictors, and JPEG), painting over the pixels a zone covers, and writing the image back
 * (Flate, same colour space and Decode array). JPEG 2000, JBIG2 and CCITT images are not decoded here: the caller
 * removes such an image whole when a zone covers part of it.
 */
import { JpegImage } from "pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs";
import { decodePDFRawStream, PDFArray, PDFContext, PDFDict, PDFName, PDFNumber, PDFObject, PDFRawStream, PDFStream } from "pdf-lib";
import { apply, flate, get, getArray, getDict, inv, nameOf, nums, resolve, type M, type Rect } from "./cos";

export type Raster = { w: number; h: number; n: number; bpc: number; samples: Uint8Array; mask: boolean; decode?: number[] };

const ABBR: Record<string, string> = {
  AHx: "ASCIIHexDecode", A85: "ASCII85Decode", LZW: "LZWDecode", Fl: "FlateDecode", RL: "RunLengthDecode",
  CCF: "CCITTFaxDecode", DCT: "DCTDecode", G: "DeviceGray", RGB: "DeviceRGB", CMYK: "DeviceCMYK", I: "Indexed",
};
export const unabbr = (s: string) => ABBR[s] ?? s;

/** Number of colour components of a colour space (and the Indexed palette, if any). */
export function components(ctx: PDFContext, cs: PDFObject | undefined, res?: PDFDict): { n: number; kind: string; base?: { n: number; kind: string }; hival?: number; lookup?: Uint8Array; range?: number[] } {
  const r = resolve(ctx, cs);
  const nm = nameOf(r);
  if (nm) {
    const u = unabbr(nm);
    if (u === "DeviceGray" || u === "CalGray") return { n: 1, kind: "gray" };
    if (u === "DeviceRGB" || u === "CalRGB") return { n: 3, kind: "rgb" };
    if (u === "DeviceCMYK") return { n: 4, kind: "cmyk" };
    // a named colour space from the resources (inline images)
    const named = getDict(ctx, res, "ColorSpace")?.get(PDFName.of(nm));
    if (named) return components(ctx, named, res);
    return { n: 0, kind: "?" };
  }
  if (r instanceof PDFArray && r.size()) {
    const fam = unabbr(nameOf(resolve(ctx, r.get(0))) ?? "");
    if (fam === "ICCBased") {
      const s = resolve(ctx, r.get(1));
      const d = s instanceof PDFStream ? s.dict : undefined;
      const N = (d?.get(PDFName.of("N")) as PDFNumber | undefined)?.asNumber?.() ?? 3;
      return { n: N, kind: N === 1 ? "gray" : N === 4 ? "cmyk" : "rgb" };
    }
    if (fam === "CalGray" || fam === "DeviceGray") return { n: 1, kind: "gray" };
    if (fam === "CalRGB" || fam === "DeviceRGB") return { n: 3, kind: "rgb" };
    if (fam === "DeviceCMYK") return { n: 4, kind: "cmyk" };
    if (fam === "Lab") {
      const d = resolve(ctx, r.get(1));
      const range = d instanceof PDFDict ? nums(ctx, getArray(ctx, d, "Range")) : [];
      return { n: 3, kind: "lab", range: range.length === 4 ? range : [-100, 100, -100, 100] };
    }
    if (fam === "Separation") return { n: 1, kind: "tint" };
    if (fam === "DeviceN") { const names = resolve(ctx, r.get(1)); return { n: names instanceof PDFArray ? names.size() : 1, kind: "tint" }; }
    if (fam === "Indexed") {
      const base = components(ctx, r.get(1), res);
      const hival = (resolve(ctx, r.get(2)) as PDFNumber | undefined)?.asNumber?.() ?? 255;
      const lk = resolve(ctx, r.get(3));
      let lookup: Uint8Array | undefined;
      if (lk instanceof PDFStream) lookup = decodeAll(ctx, lk.dict, (lk as PDFRawStream).contents ?? new Uint8Array(0)) ?? undefined;
      else if (lk && "asBytes" in lk) lookup = (lk as unknown as { asBytes(): Uint8Array }).asBytes();
      return { n: 1, kind: "indexed", base: { n: base.n, kind: base.kind }, hival, lookup };
    }
  }
  return { n: 0, kind: "?" };
}

/** Non-image filters applied (with predictors); null if a filter is not one of ours. */
function decodeAll(ctx: PDFContext, dict: PDFDict, data: Uint8Array, stopAtImage = false): Uint8Array | null {
  const fl = get(ctx, dict, "Filter") ?? get(ctx, dict, "F");
  const parms = get(ctx, dict, "DecodeParms") ?? get(ctx, dict, "DP");
  const list = fl instanceof PDFName ? [fl.decodeText()] : fl instanceof PDFArray ? fl.asArray().map((x) => nameOf(resolve(ctx, x)) ?? "") : [];
  const plist = parms instanceof PDFArray ? parms.asArray().map((x) => resolve(ctx, x)) : list.map(() => parms);
  let cur = data;
  for (let i = 0; i < list.length; i++) {
    const f = unabbr(list[i]);
    if (f === "DCTDecode" || f === "JPXDecode" || f === "JBIG2Decode" || f === "CCITTFaxDecode") {
      if (stopAtImage && i === list.length - 1) return cur;
      return null;
    }
    const d = ctx.obj({ Filter: f }) as PDFDict;
    try { cur = decodePDFRawStream(PDFRawStream.of(d, cur)).decode(); } catch { return null; }
    const p = plist[i];
    if (p instanceof PDFDict && (f === "FlateDecode" || f === "LZWDecode")) cur = unpredict(ctx, p, cur);
  }
  return cur;
}

function unpredict(ctx: PDFContext, p: PDFDict, data: Uint8Array): Uint8Array {
  const pred = (get(ctx, p, "Predictor") as PDFNumber | undefined)?.asNumber?.() ?? 1;
  if (pred < 2) return data;
  const colors = (get(ctx, p, "Colors") as PDFNumber | undefined)?.asNumber?.() ?? 1;
  const bpc = (get(ctx, p, "BitsPerComponent") as PDFNumber | undefined)?.asNumber?.() ?? 8;
  const cols = (get(ctx, p, "Columns") as PDFNumber | undefined)?.asNumber?.() ?? 1;
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const row = Math.ceil((colors * bpc * cols) / 8);
  if (pred === 2) {
    if (bpc !== 8) return data;
    const out = data.slice();
    for (let r = 0; r + row <= out.length; r += row) for (let i = bpp; i < row; i++) out[r + i] = (out[r + i] + out[r + i - bpp]) & 255;
    return out;
  }
  const rows = Math.floor(data.length / (row + 1));
  const out = new Uint8Array(rows * row);
  let prev = new Uint8Array(row);
  for (let r = 0; r < rows; r++) {
    const t = data[r * (row + 1)];
    const src = data.subarray(r * (row + 1) + 1, (r + 1) * (row + 1));
    const cur = out.subarray(r * row, (r + 1) * row);
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = src[i];
      if (t === 1) v += a;
      else if (t === 2) v += b;
      else if (t === 3) v += (a + b) >> 1;
      else if (t === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  return out;
}

const numIn = (ctx: PDFContext, d: PDFDict, a: string, b: string, dflt: number) => {
  const v = get(ctx, d, a) ?? get(ctx, d, b);
  return v instanceof PDFNumber ? v.asNumber() : dflt;
};

/** Decodes an image (XObject dictionary + raw data, or an inline image's dictionary) into unpacked samples. */
export function decodeImage(ctx: PDFContext, dict: PDFDict, data: Uint8Array, res?: PDFDict): Raster | null {
  const w = numIn(ctx, dict, "Width", "W", 0), h = numIn(ctx, dict, "Height", "H", 0);
  if (!(w > 0 && h > 0) || w * h > 64e6) return null;
  const maskObj = get(ctx, dict, "ImageMask") ?? get(ctx, dict, "IM");
  const mask = maskObj?.toString() === "true";
  const csObj = get(ctx, dict, "ColorSpace") ?? get(ctx, dict, "CS");
  const cs = mask ? { n: 1, kind: "mask" } : components(ctx, csObj, res);
  const decArr = getArray(ctx, dict, "Decode") ?? getArray(ctx, dict, "D");
  const decode = decArr ? nums(ctx, decArr) : undefined;
  const fl = get(ctx, dict, "Filter") ?? get(ctx, dict, "F");
  const list = fl instanceof PDFName ? [fl.decodeText()] : fl instanceof PDFArray ? fl.asArray().map((x) => nameOf(resolve(ctx, x)) ?? "") : [];
  const last = unabbr(list[list.length - 1] ?? "");
  const pre = decodeAll(ctx, dict, data, true);
  if (!pre) return null;
  if (last === "DCTDecode") {
    try {
      const j = new JpegImage({ decodeTransform: undefined, colorTransform: -1 });
      j.parse(pre);
      const out = j.getData({ width: j.width, height: j.height, forceRGB: false, isSourcePDF: true } as never) as Uint8Array;
      const n = (j as unknown as { numComponents: number }).numComponents;
      if (j.width !== w || j.height !== h || out.length !== w * h * n) return null;
      return { w, h, n, bpc: 8, samples: out, mask: false, decode };
    } catch {
      return null;
    }
  }
  if (!cs.n) return null;
  const bpc = mask ? 1 : numIn(ctx, dict, "BitsPerComponent", "BPC", 8);
  const n = cs.n;
  const rowBytes = Math.ceil((w * n * bpc) / 8);
  if (pre.length < rowBytes * h) return null;
  const samples = new Uint8Array(w * h * n);
  for (let y = 0; y < h; y++) {
    const row = pre.subarray(y * rowBytes, (y + 1) * rowBytes);
    const o = y * w * n;
    if (bpc === 8) samples.set(row.subarray(0, w * n), o);
    else if (bpc === 16) for (let i = 0; i < w * n; i++) samples[o + i] = row[i * 2];
    else {
      const per = 8 / bpc, maskBits = (1 << bpc) - 1;
      for (let i = 0; i < w * n; i++) samples[o + i] = (row[Math.floor(i / per)] >> (8 - bpc * ((i % per) + 1))) & maskBits;
    }
  }
  return { w, h, n, bpc: bpc === 16 ? 8 : bpc, samples, mask, decode };
}

/** The raw sample values that show white (erasing) or black for an image's colour space. */
export function fillValues(ctx: PDFContext, dict: PDFDict, r: Raster, black: boolean, res?: PDFDict): number[] {
  const max = (1 << r.bpc) - 1;
  const csObj = get(ctx, dict, "ColorSpace") ?? get(ctx, dict, "CS");
  const cs = r.mask ? { n: 1, kind: "mask" } as ReturnType<typeof components> : components(ctx, csObj, res);
  const want: number[] = [];
  let ranges: [number, number][] = [];
  switch (cs.kind) {
    case "mask": {
      const inverted = r.decode?.[0] === 1;
      return [inverted ? 0 : max]; // not painted, whichever colour was asked
    }
    case "gray": want.push(black ? 0 : 1); break;
    case "rgb": want.push(...Array(r.n).fill(black ? 0 : 1)); break;
    case "cmyk": want.push(0, 0, 0, black ? 1 : 0); break;
    case "lab": want.push(black ? 0 : 100, 0, 0); ranges = [[0, 100], [cs.range![0], cs.range![1]], [cs.range![2], cs.range![3]]]; break;
    case "tint": want.push(...Array(r.n).fill(black ? 1 : 0)); break;
    case "indexed": {
      // the palette entry closest to white (or black)
      const lk = cs.lookup, bn = cs.base?.n ?? 3;
      let best = black ? 0 : cs.hival ?? max, bestD = Infinity;
      if (lk) for (let i = 0; i <= (cs.hival ?? 0) && (i + 1) * bn <= lk.length; i++) {
        let lum = 0;
        for (let c = 0; c < bn; c++) lum += lk[i * bn + c];
        lum /= bn * 255;
        if (cs.base?.kind === "cmyk") lum = 1 - lum;
        const d = Math.abs(lum - (black ? 0 : 1));
        if (d < bestD) { bestD = d; best = i; }
      }
      return [Math.min(best, max)];
    }
    default: want.push(...Array(r.n).fill(black ? 0 : 1));
  }
  return want.slice(0, r.n).map((d, i) => {
    const [lo, hi] = r.decode && r.decode.length >= 2 * (i + 1) ? [r.decode[2 * i], r.decode[2 * i + 1]] : ranges[i] ?? [0, 1];
    const t = hi === lo ? 0 : (d - lo) / (hi - lo);
    return Math.max(0, Math.min(max, Math.round(t * max)));
  });
}

/**
 * The pixels of an image drawn with `m` (its unit square to page space) that the zones touch: a mask (1 = hit)
 * and how many were hit.
 */
export function hitPixels(w: number, h: number, m: M, zones: Rect[]): { hit: Uint8Array; count: number } {
  const hit = new Uint8Array(w * h);
  let count = 0;
  const im = inv(m);
  // half a pixel's extent in page space, so a pixel the zone only grazes counts too
  const px = (Math.abs(m[0]) + Math.abs(m[2])) / w / 2, py = (Math.abs(m[1]) + Math.abs(m[3])) / h / 2;
  for (const z of zones) {
    const zz = { x0: z.x0 - px, y0: z.y0 - py, x1: z.x1 + px, y1: z.y1 + py };
    // the zone in pixel coordinates, to visit only the pixels it can contain
    const corners = [apply(im, zz.x0, zz.y0), apply(im, zz.x1, zz.y0), apply(im, zz.x0, zz.y1), apply(im, zz.x1, zz.y1)];
    const us = corners.map((c) => c[0] * w), vs = corners.map((c) => (1 - c[1]) * h);
    const i0 = Math.max(0, Math.floor(Math.min(...us))), i1 = Math.min(w - 1, Math.ceil(Math.max(...us)));
    const j0 = Math.max(0, Math.floor(Math.min(...vs))), j1 = Math.min(h - 1, Math.ceil(Math.max(...vs)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * w + i;
      if (hit[k]) continue;
      const [x, y] = apply(m, (i + 0.5) / w, 1 - (j + 0.5) / h);
      if (x >= zz.x0 && x <= zz.x1 && y >= zz.y0 && y <= zz.y1) { hit[k] = 1; count++; }
    }
  }
  return { hit, count };
}

/** Packs samples back at their bit depth. */
export function pack(r: Raster): Uint8Array {
  const { w, h, n, bpc, samples } = r;
  if (bpc === 8) return samples;
  const rowBytes = Math.ceil((w * n * bpc) / 8);
  const out = new Uint8Array(rowBytes * h);
  const per = 8 / bpc;
  for (let y = 0; y < h; y++) for (let i = 0; i < w * n; i++) {
    out[y * rowBytes + Math.floor(i / per)] |= samples[y * w * n + i] << (8 - bpc * ((i % per) + 1));
  }
  return out;
}

/**
 * A copy of an image XObject with the hit pixels painted over (and its soft mask, if it has one, made transparent
 * there when erasing, opaque when blacking out). Returns null when the image cannot be decoded.
 */
export function paintImage(ctx: PDFContext, stream: PDFRawStream, m: M, zones: Rect[], black: boolean, res?: PDFDict): { dict: PDFDict; data: Uint8Array; all: boolean } | null {
  const r = decodeImage(ctx, stream.dict, stream.contents, res);
  if (!r) return null;
  const { hit, count } = hitPixels(r.w, r.h, m, zones);
  if (count === 0) return { dict: stream.dict, data: stream.contents, all: false };
  const fill = fillValues(ctx, stream.dict, r, black, res);
  for (let k = 0; k < r.w * r.h; k++) if (hit[k]) for (let c = 0; c < r.n; c++) r.samples[k * r.n + c] = fill[c] ?? fill[0];
  const dict = ctx.obj({}) as PDFDict;
  for (const [k, v] of stream.dict.entries()) {
    const key = k.decodeText();
    if (key === "Filter" || key === "DecodeParms" || key === "Length" || key === "SMask" || key === "BitsPerComponent") continue;
    dict.set(k, v);
  }
  dict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(r.mask ? 1 : r.bpc));
  const smaskObj = get(ctx, stream.dict, "SMask");
  if (smaskObj instanceof PDFRawStream) {
    const sm = decodeImage(ctx, smaskObj.dict, smaskObj.contents);
    if (!sm) return null;
    const sh = hitPixels(sm.w, sm.h, m, zones).hit;
    const v = black ? (1 << sm.bpc) - 1 : 0;
    for (let k = 0; k < sm.w * sm.h; k++) if (sh[k]) sm.samples[k] = v;
    const smDict = ctx.obj({}) as PDFDict;
    for (const [k, val] of smaskObj.dict.entries()) {
      const key = k.decodeText();
      if (key === "Filter" || key === "DecodeParms" || key === "Length" || key === "BitsPerComponent") continue;
      smDict.set(k, val);
    }
    smDict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(sm.bpc));
    dict.set(PDFName.of("SMask"), ctx.register(flate(smDict, pack(sm))));
  }
  return { dict, data: pack(r), all: count === r.w * r.h };
}
