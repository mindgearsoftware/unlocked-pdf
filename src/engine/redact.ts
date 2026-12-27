/**
 * Real redaction: what a zone covers is taken out of the page's content, not covered up.
 *
 * The page's content streams are read operator by operator with the graphics state followed (interp.ts), and
 * written again without what falls in the zones:
 *  - text: each glyph of Tj, TJ, ' and " is measured with the font's widths (simple and CID fonts); a glyph the
 *    zone touches is replaced by a TJ position adjustment of exactly its advance, so the rest of the line stays put;
 *  - images (XObjects and inline images): removed when covered whole, otherwise the covered pixels are painted over
 *    and the image is written again;
 *  - vector drawings: removed when the zone touches (or covers, as asked) their painted box;
 *  - form XObjects: the same, recursively, on a copy (the original may be used elsewhere);
 *  - annotations, form fields and links in the zones are removed;
 *  - marked content whose /ActualText (or /Alt, /E) would repeat removed text loses those entries.
 * The file is then saved whole (no incremental update) and objects nothing refers to any more are dropped.
 */
import {
  PDFArray, PDFBool, PDFContext, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFObject, PDFRawStream, PDFRef,
  PDFStream, PDFString,
} from "pdf-lib";
import {
  boundsOf, contains, dictOf, flate, get, getArray, getDict, intersects, mul, nameOf, nums, resolve, shallowCopy,
  streamBytes, type M, type Rect, union, EMPTY,
} from "./cos";
import { FontCache } from "./fonts";
import { paintImage } from "./images";
import { imageBox, Machine } from "./interp";
import { num, parseOps, writeOps, type Op, type Tok } from "./lexer";

export type RedactMode = {
  text: boolean;
  /** "pixels": covered pixels painted over (whole image removed when covered whole); "remove": any image touched goes */
  images: "none" | "pixels" | "remove";
  /** "touched": a drawing the zone touches goes; "covered": only one the zone covers whole */
  paths: "none" | "touched" | "covered";
  /** paint pixels black instead of white, and draw a black box over each zone after redacting */
  black: boolean;
};

const PAINT = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"]);
const SHOW = new Set(["Tj", "TJ", "'", "\""]);

function tokToPdf(ctx: PDFContext, t: Tok): PDFObject {
  switch (t.k) {
    case "num": return PDFNumber.of(t.v);
    case "name": return PDFName.of(t.v);
    case "str": return PDFHexString.of(Array.from(t.b, (b) => b.toString(16).padStart(2, "0")).join(""));
    case "arr": { const a = ctx.obj([]) as PDFArray; for (const x of t.v) a.push(tokToPdf(ctx, x)); return a; }
    case "dict": { const d = ctx.obj({}) as PDFDict; for (const [k, v] of t.v) d.set(PDFName.of(k), tokToPdf(ctx, v)); return d; }
    case "bool": return t.v ? PDFBool.True : PDFBool.False;
    case "null": return PDFNull;
  }
}

type Frame = { op: Op; actual: boolean; hit: boolean };

export class Redactor {
  readonly fonts: FontCache;
  changed = false;
  private seq = 0;

  constructor(readonly ctx: PDFContext, readonly zones: Rect[], readonly mode: RedactMode, fonts?: FontCache) {
    this.fonts = fonts ?? new FontCache(ctx);
  }

  private touches(r: Rect) { return this.zones.some((z) => intersects(r, z)); }
  private covers(r: Rect) { return this.zones.some((z) => contains(z, r)); }

  /** Whether a zone overlaps a (possibly rotated) glyph: its box first, then the separating axes of the quad. */
  private touchesQuad(box: Rect, q: [number, number][]) {
    return this.zones.some((z) => {
      if (!intersects(box, z)) return false;
      // the box's axes are already checked; the quad's two edge normals remain
      for (let i = 0; i < 2; i++) {
        const [ax, ay] = q[i], [bx, by] = q[i + 1];
        const nx = -(by - ay), ny = bx - ax;
        const proj = (x: number, y: number) => x * nx + y * ny;
        const qs = q.map(([x, y]) => proj(x, y));
        const zs = [proj(z.x0, z.y0), proj(z.x1, z.y0), proj(z.x0, z.y1), proj(z.x1, z.y1)];
        if (Math.max(...zs) <= Math.min(...qs) || Math.max(...qs) <= Math.min(...zs)) return false;
      }
      return true;
    });
  }

  /** A resource name not used in `d`. */
  private fresh(d: PDFDict, prefix: string): string {
    for (;;) {
      const n = `${prefix}${++this.seq}`;
      if (!d.has(PDFName.of(n))) return n;
    }
  }

  /**
   * Rewrites one content stream (page or form). `res` is copied before any change, so shared resource
   * dictionaries are never modified; the (possibly new) resources are returned with the operators.
   */
  rewrite(ops: Op[], res: PDFDict | undefined, ctm: M, depth: number, seen: Set<PDFObject>): { ops: Op[]; res: PDFDict | undefined; changed: boolean } {
    const ctx = this.ctx;
    const m = new Machine(ctx, this.fonts, res, ctm);
    const out: Op[] = [];
    const frames: Frame[] = [];
    let changed = false;
    let ownRes: PDFDict | undefined;
    let ownX: PDFDict | undefined;
    /** XObject names whose drawing was removed or replaced: their entries go, so the old object leaves the file */
    const dropped = new Set<string>();
    const xobjects = () => {
      if (!ownRes) { ownRes = res ? shallowCopy(ctx, res) : (ctx.obj({}) as PDFDict); }
      if (!ownX) {
        const cur = getDict(ctx, ownRes, "XObject");
        ownX = cur ? shallowCopy(ctx, cur) : (ctx.obj({}) as PDFDict);
        ownRes.set(PDFName.of("XObject"), ownX);
      }
      return ownX;
    };
    const markHit = () => { for (const f of frames) if (f.actual) f.hit = true; };

    for (const op of ops) {
      if (m.pathOp(op, out.length)) { out.push(op); continue; }

      if (PAINT.has(op.op)) {
        const p = m.endPath(op.op);
        if (op.op === "n" || this.mode.paths === "none") { out.push(op); continue; }
        const gone = this.mode.paths === "touched" ? this.touches(p.box) : this.covers(p.box);
        if (!gone) { out.push(op); continue; }
        changed = true;
        if (p.clip) out.push({ op: "n", args: [] });
        else if (p.start !== null) out.length = p.start;
        continue;
      }

      if (SHOW.has(op.op)) {
        if (op.op === "'" || op.op === "\"") m.exec(op);
        const parts = m.show(op);
        if (!this.mode.text) { out.push(op); continue; }
        let any = false;
        const arr: Tok[] = [];
        const pushNum = (v: number) => {
          const last = arr[arr.length - 1];
          if (last?.k === "num") arr[arr.length - 1] = num(last.v + v); else arr.push(num(v));
        };
        for (const part of parts) {
          if ("adjust" in part) { pushNum(part.adjust); continue; }
          let keep: number[] = [];
          const flush = () => { if (keep.length) { arr.push({ k: "str", b: Uint8Array.from(keep), hex: part.hex }); keep = []; } };
          for (const g of part.glyphs) {
            if (this.touchesQuad(g.hit, g.quad)) {
              any = true;
              flush();
              if (g.cancel) pushNum(g.cancel);
            } else keep.push(...g.code.bytes);
          }
          flush();
        }
        if (!any) { out.push(op); continue; }
        changed = true;
        markHit();
        if (op.op === "'") out.push({ op: "T*", args: [] });
        if (op.op === "\"") out.push({ op: "Tw", args: [op.args[0]] }, { op: "Tc", args: [op.args[1]] }, { op: "T*", args: [] });
        const cleaned = arr.filter((t) => !(t.k === "num" && Math.abs(t.v) < 1e-6));
        if (cleaned.some((t) => t.k === "str")) out.push({ op: "TJ", args: [{ k: "arr", v: cleaned }] });
        else if (cleaned.length) out.push({ op: "TJ", args: [{ k: "arr", v: cleaned }] });
        continue;
      }

      if (op.op === "Do" && op.args[0]?.k === "name") {
        const nm = op.args[0].v;
        const xref = getDict(ctx, ownRes ?? res, "XObject")?.get(PDFName.of(nm));
        const xo = resolve(ctx, xref);
        if (!(xo instanceof PDFStream)) { out.push(op); continue; }
        const sub = nameOf(xo.dict.get(PDFName.of("Subtype")));
        if (sub === "Image") {
          const box = imageBox(m.gs.ctm);
          if (this.mode.images === "none" || !this.touches(box)) { out.push(op); continue; }
          changed = true;
          markHit();
          if (this.mode.images === "remove" || this.covers(box)) { dropped.add(nm); continue; }
          const painted = xo instanceof PDFRawStream ? paintImage(ctx, xo, m.gs.ctm, this.zones, this.mode.black, ownRes ?? res) : null;
          if (!painted || painted.all) { dropped.add(nm); continue; } // undecodable or covered whole: the image goes
          if (painted.data === (xo as PDFRawStream).contents) { out.push(op); continue; }
          const ref = ctx.register(flate(painted.dict, painted.data));
          const x = xobjects();
          const fresh = this.fresh(x, "RdIm");
          x.set(PDFName.of(fresh), ref);
          dropped.add(nm);
          out.push({ op: "Do", args: [{ k: "name", v: fresh, s: fresh }] });
          continue;
        }
        if (sub === "Form") {
          const fm = nums(ctx, getArray(ctx, xo.dict, "Matrix"));
          const ctm2 = mul(fm.length === 6 ? (fm as M) : [1, 0, 0, 1, 0, 0], m.gs.ctm);
          const bb = nums(ctx, getArray(ctx, xo.dict, "BBox"));
          const box = bb.length === 4 ? boundsOf(ctm2, bb[0], bb[1], bb[2], bb[3]) : boundsOf(ctm2, -1e6, -1e6, 1e6, 1e6);
          if (!this.touches(box) || depth > 12 || seen.has(xo)) { out.push(op); continue; }
          const data = streamBytes(xo);
          if (!data) { out.push(op); continue; }
          const formRes = getDict(ctx, xo.dict, "Resources") ?? (ownRes ?? res);
          seen.add(xo);
          const r = this.rewrite(parseOps(data), formRes, ctm2, depth + 1, seen);
          seen.delete(xo);
          if (!r.changed) { out.push(op); continue; }
          changed = true;
          markHit();
          const d = ctx.obj({}) as PDFDict;
          for (const [k, v] of xo.dict.entries()) {
            const key = k.decodeText();
            if (key === "Filter" || key === "DecodeParms" || key === "Length") continue;
            d.set(k, v);
          }
          if (r.res) d.set(PDFName.of("Resources"), r.res);
          const ref = ctx.register(flate(d, writeOps(r.ops)));
          const x = xobjects();
          const fresh = this.fresh(x, "RdFm");
          x.set(PDFName.of(fresh), ref);
          dropped.add(nm);
          out.push({ op: "Do", args: [{ k: "name", v: fresh, s: fresh }] });
          continue;
        }
        out.push(op);
        continue;
      }

      if (op.op === "BI" && op.image) {
        const box = imageBox(m.gs.ctm);
        if (this.mode.images === "none" || !this.touches(box)) { out.push(op); continue; }
        changed = true;
        markHit();
        if (this.mode.images === "remove" || this.covers(box)) continue;
        const dict = tokToPdf(ctx, { k: "dict", v: op.image.dict }) as PDFDict;
        const painted = paintImage(ctx, PDFRawStream.of(dict, op.image.data), m.gs.ctm, this.zones, this.mode.black, ownRes ?? res);
        if (!painted || painted.all) continue;
        // written back unfiltered, with the same size, colour space and decoding
        const nd = new Map<string, Tok>();
        for (const [k, v] of op.image.dict) if (!["F", "Filter", "DP", "DecodeParms", "BPC", "BitsPerComponent", "L", "Length"].includes(k)) nd.set(k, v);
        const bpc = (painted.dict.get(PDFName.of("BitsPerComponent")) as PDFNumber).asNumber();
        nd.set("BPC", num(bpc));
        out.push({ op: "BI", args: [], image: { dict: nd, data: painted.data } });
        continue;
      }

      if (op.op === "BDC") {
        const props = op.args[1];
        let actual = false;
        if (props?.k === "dict") actual = ["ActualText", "Alt", "E"].some((k) => props.v.has(k));
        else if (props?.k === "name") {
          const pd = getDict(ctx, getDict(ctx, ownRes ?? res, "Properties"), props.v);
          actual = Boolean(pd && ["ActualText", "Alt", "E"].some((k) => pd.has(PDFName.of(k))));
        }
        const copy: Op = { op: op.op, args: op.args.slice() };
        frames.push({ op: copy, actual, hit: false });
        out.push(copy);
        continue;
      }
      if (op.op === "BMC") { frames.push({ op, actual: false, hit: false }); out.push(op); continue; }
      if (op.op === "EMC") {
        const f = frames.pop();
        if (f?.actual && f.hit) this.stripActual(f.op, ownRes ?? res);
        out.push(op);
        continue;
      }

      m.exec(op);
      out.push(op);
    }
    for (const f of frames) if (f.actual && f.hit) this.stripActual(f.op, ownRes ?? res);
    if (dropped.size) {
      const used = new Set(out.filter((o) => o.op === "Do" && o.args[0]?.k === "name").map((o) => (o.args[0] as { v: string }).v));
      const gone = [...dropped].filter((n) => !used.has(n));
      if (gone.length) {
        const x = xobjects();
        for (const n of gone) x.delete(PDFName.of(n));
      }
    }
    if (changed) this.changed = true;
    return { ops: out, res: ownRes ?? res, changed };
  }

  /** A marked-content start whose replacement text would repeat what was removed: kept, without that text. */
  private stripActual(op: Op, res: PDFDict | undefined) {
    const props = op.args[1];
    let entries: Map<string, Tok> | undefined;
    if (props?.k === "dict") entries = props.v;
    else if (props?.k === "name") {
      const pd = getDict(this.ctx, getDict(this.ctx, res, "Properties"), props.v);
      entries = new Map();
      const mcid = pd?.get(PDFName.of("MCID"));
      if (mcid instanceof PDFNumber) entries.set("MCID", num(mcid.asNumber()));
    }
    const kept = new Map<string, Tok>();
    for (const [k, v] of entries ?? []) if (!["ActualText", "Alt", "E"].includes(k)) kept.set(k, v);
    if (kept.size) op.args[1] = { k: "dict", v: kept };
    else { op.op = "BMC"; op.args = [op.args[0]]; }
  }
}

/** The page's content streams joined into one buffer. */
export function pageContent(ctx: PDFContext, page: PDFDict): Uint8Array {
  const c = resolve(ctx, page.get(PDFName.of("Contents")));
  const parts: Uint8Array[] = [];
  if (c instanceof PDFArray) for (const x of c.asArray()) { const b = streamBytes(resolve(ctx, x)); if (b) parts.push(b); }
  else { const b = streamBytes(c); if (b) parts.push(b); }
  let n = 0;
  for (const p of parts) n += p.length + 1;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; out[o++] = 10; }
  return out;
}

/** Annotations (and form fields, links) in the zones are removed, with their popups and their fields. */
export function removeAnnotations(ctx: PDFContext, page: PDFDict, toPage: M, zones: Rect[]): number {
  const annots = getArray(ctx, page, "Annots");
  if (!annots) return 0;
  const keep: PDFObject[] = [];
  const gone = new Set<PDFObject>();
  for (const a of annots.asArray()) {
    const d = dictOf(ctx, a);
    const r = nums(ctx, getArray(ctx, d, "Rect"));
    if (d && r.length === 4) {
      const box = boundsOf(toPage, Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3]));
      if (zones.some((z) => intersects(box, z))) { gone.add(d); if (a instanceof PDFRef) gone.add(a); continue; }
    }
    keep.push(a);
  }
  // popups belong to their parent: they go with it
  const final = keep.filter((a) => {
    const d = dictOf(ctx, a);
    const parent = d?.get(PDFName.of("Parent"));
    return !(nameOf(d?.get(PDFName.of("Subtype"))) === "Popup" && parent && (gone.has(parent) || gone.has(resolve(ctx, parent)!)));
  });
  const removed = annots.size() - final.length;
  if (!removed) return 0;
  page.set(PDFName.of("Annots"), ctx.obj(final));
  const widgets = [...gone].filter((x) => x instanceof PDFDict && nameOf(x.get(PDFName.of("Subtype"))) === "Widget") as PDFDict[];
  if (widgets.length) removeFields(ctx, widgets, gone);
  return removed;
}

/** Takes removed widgets out of the AcroForm field tree (a field left with no widgets goes too). */
function removeFields(ctx: PDFContext, widgets: PDFDict[], gone: Set<PDFObject>) {
  const isGone = (o: PDFObject) => gone.has(o) || gone.has(resolve(ctx, o)!);
  const clean = (arr: PDFArray | undefined): boolean => {
    if (!arr) return false;
    let emptied = false;
    for (let i = arr.size() - 1; i >= 0; i--) {
      const kidRef = arr.get(i);
      const kid = dictOf(ctx, kidRef);
      if (!kid) continue;
      if (isGone(kidRef) || isGone(kid)) { arr.remove(i); continue; }
      const kids = getArray(ctx, kid, "Kids");
      if (kids && clean(kids) && kids.size() === 0) { arr.remove(i); gone.add(kid); }
    }
    emptied = arr.size() === 0;
    return emptied;
  };
  const trailerRoot = dictOf(ctx, ctx.trailerInfo.Root);
  const form = getDict(ctx, trailerRoot, "AcroForm");
  clean(getArray(ctx, form, "Fields"));
  void widgets;
}

/** Union of rects, for tests and callers. */
export const around = (rs: Rect[]) => rs.reduce(union, EMPTY);
export { PDFString };
