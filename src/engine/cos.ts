/**
 * Small helpers over pdf-lib's object model (the "COS" layer: dictionaries, arrays, names, streams), so the rest of
 * the engine reads like the PDF specification instead of like pdf-lib's API.
 */
import pako from "pako";
import {
  decodePDFRawStream, PDFArray, PDFBool, PDFContext, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFObject,
  PDFRawStream, PDFRef, PDFStream, PDFString,
} from "pdf-lib";

export type M = [number, number, number, number, number, number];
export const IDENTITY: M = [1, 0, 0, 1, 0, 0];

/** `a` then `b`: a point goes through `a` first. */
export function mul(a: M, b: M): M {
  return [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

export function inv(m: M): M {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (!det || !isFinite(det)) return [1, 0, 0, 1, 0, 0];
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export type Rect = { x0: number; y0: number; x1: number; y1: number };
export const EMPTY: Rect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

/** The box around a rectangle (or unit square) after a transform. */
export function boundsOf(m: M, x0 = 0, y0 = 0, x1 = 1, y1 = 1): Rect {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export const union = (a: Rect, b: Rect): Rect => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const isEmpty = (r: Rect) => !(r.x1 >= r.x0 && r.y1 >= r.y0) || !isFinite(r.x0) || !isFinite(r.y0) || !isFinite(r.x1) || !isFinite(r.y1);
export const intersects = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
export const contains = (outer: Rect, inner: Rect) => inner.x0 >= outer.x0 && inner.y0 >= outer.y0 && inner.x1 <= outer.x1 && inner.y1 <= outer.y1;

// ---------------------------------------------------------------------------------------------- objects

export const name = (s: string) => PDFName.of(s);

/** Follows references. */
export function resolve(ctx: PDFContext, o: PDFObject | undefined): PDFObject | undefined {
  let cur = o;
  for (let i = 0; cur instanceof PDFRef && i < 32; i++) cur = ctx.lookup(cur);
  return cur instanceof PDFRef ? undefined : cur;
}

export function dictOf(ctx: PDFContext, o: PDFObject | undefined): PDFDict | undefined {
  const r = resolve(ctx, o);
  if (r instanceof PDFDict) return r;
  if (r instanceof PDFStream) return r.dict;
  return undefined;
}

export const get = (ctx: PDFContext, d: PDFDict | undefined, key: string) => (d ? resolve(ctx, d.get(name(key))) : undefined);
export const getDict = (ctx: PDFContext, d: PDFDict | undefined, key: string) => dictOf(ctx, d?.get(name(key)));
export function getArray(ctx: PDFContext, d: PDFDict | undefined, key: string): PDFArray | undefined {
  const v = get(ctx, d, key);
  return v instanceof PDFArray ? v : undefined;
}
export function num(o: PDFObject | undefined, dflt = 0): number {
  return o instanceof PDFNumber ? o.asNumber() : dflt;
}
export const getNum = (ctx: PDFContext, d: PDFDict | undefined, key: string, dflt = 0) => num(get(ctx, d, key), dflt);
/** A name's text without the slash, or undefined. */
export function nameOf(o: PDFObject | undefined): string | undefined {
  return o instanceof PDFName ? o.decodeText() : undefined;
}
export const getName = (ctx: PDFContext, d: PDFDict | undefined, key: string) => nameOf(get(ctx, d, key));
export function getBool(ctx: PDFContext, d: PDFDict | undefined, key: string, dflt = false): boolean {
  const v = get(ctx, d, key);
  return v instanceof PDFBool ? v.asBoolean() : dflt;
}

export function nums(ctx: PDFContext, a: PDFArray | undefined): number[] {
  if (!a) return [];
  const out: number[] = [];
  for (let i = 0; i < a.size(); i++) out.push(num(resolve(ctx, a.get(i))));
  return out;
}

/** The raw bytes of a PDF string (literal or hex). */
export function stringBytes(o: PDFObject | undefined): Uint8Array | undefined {
  if (o instanceof PDFString || o instanceof PDFHexString) return o.asBytes();
  return undefined;
}

/** A text string (PDFDocEncoding or UTF-16BE with BOM) as JS text. */
export function textOf(o: PDFObject | undefined): string | undefined {
  if (o instanceof PDFString || o instanceof PDFHexString) {
    try { return o.decodeText(); } catch { return undefined; }
  }
  return undefined;
}

export function hexOf(bytes: Uint8Array): PDFHexString {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return PDFHexString.of(s);
}

/** The decoded data of a stream; null when a filter is not one we decode here (images: see images.ts). */
export function streamBytes(s: PDFObject | undefined): Uint8Array | null {
  if (!(s instanceof PDFRawStream)) {
    if (s instanceof PDFStream) {
      try { return s.getContents(); } catch { return null; }
    }
    return null;
  }
  if (!s.dict.get(name("Filter"))) return s.contents;
  try { return decodePDFRawStream(s).decode(); } catch { return null; }
}

/** The filters of a stream as a list of names. */
export function filters(ctx: PDFContext, d: PDFDict): string[] {
  const f = get(ctx, d, "Filter");
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) return f.asArray().map((x) => nameOf(resolve(ctx, x)) ?? "");
  return [];
}

/** Inheritable page attribute (Resources, MediaBox, CropBox, Rotate). */
export function inherited(ctx: PDFContext, page: PDFDict, key: string): PDFObject | undefined {
  let node: PDFDict | undefined = page;
  for (let i = 0; node && i < 64; i++) {
    const v = node.get(name(key));
    if (v !== undefined && resolve(ctx, v) !== PDFNull) return resolve(ctx, v);
    node = dictOf(ctx, node.get(name("Parent")));
  }
  return undefined;
}

/** Every object reachable from the trailer; the rest is garbage left by edits (old contents, removed pages…). */
export function collectGarbage(ctx: PDFContext) {
  const seen = new Set<string>();
  const stack: PDFObject[] = [];
  const t = ctx.trailerInfo;
  for (const o of [t.Root, t.Info, t.ID]) if (o) stack.push(o);
  while (stack.length) {
    const o = stack.pop()!;
    if (o instanceof PDFRef) {
      const k = o.tag;
      if (seen.has(k)) continue;
      seen.add(k);
      const v = ctx.lookup(o);
      if (v) stack.push(v);
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) stack.push(v);
    } else if (o instanceof PDFArray) {
      for (const v of o.asArray()) stack.push(v);
    } else if (o instanceof PDFStream) {
      stack.push(o.dict);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

/** A Flate-compressed stream with the given dictionary (its Filter, DecodeParms and Length are set here). */
export function flate(dict: PDFDict, bytes: Uint8Array): PDFRawStream {
  dict.delete(name("DecodeParms"));
  dict.set(name("Filter"), name("FlateDecode"));
  const z = pako.deflate(bytes);
  dict.set(name("Length"), PDFNumber.of(z.length));
  return PDFRawStream.of(dict, z);
}

/** A shallow copy of a dictionary (values shared). */
export function shallowCopy(ctx: PDFContext, d: PDFDict): PDFDict {
  const out = ctx.obj({}) as PDFDict;
  for (const [k, v] of d.entries()) out.set(k, v);
  return out;
}

export { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream };
