/**
 * The graphics state machine of a content stream (ISO 32000 §8.4, §9.3): the transformation matrix, the text
 * matrices and text parameters, the current path. It only follows the state and measures what each operator
 * draws, in page space (y down); what to do with it (measure for hover, remove for redaction) is up to the caller.
 */
import { PDFArray, PDFContext, PDFDict, PDFName, PDFNumber } from "pdf-lib";
import { apply, boundsOf, EMPTY, get, getDict, mul, resolve, type M, type Rect, union } from "./cos";
import { FontCache, FontInfo, type Code } from "./fonts";
import { components } from "./images";
import type { Op, Tok } from "./lexer";

const cmyk = (c: number, m: number, y: number, k: number): [number, number, number] => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

export class GState {
  ctm: M;
  lw = 1;
  font?: FontInfo;
  fs = 0;
  tc = 0;
  tw = 0;
  th = 1;
  tl = 0;
  ts = 0;
  tr = 0;
  /** fill colour as RGB 0..1, and how many components the fill colour space takes */
  fill: [number, number, number] = [0, 0, 0];
  fillN = 1;
  constructor(ctm: M) { this.ctm = ctm; }
  clone(): GState { const g = new GState(this.ctm); Object.assign(g, this); return g; }
}

export type Glyph = {
  code: Code;
  /** the glyph's box in page space (ascent to descent, along its advance) */
  box: Rect;
  /** the box used to decide whether a redaction zone touches the glyph: the advance trimmed at both ends */
  hit: Rect;
  /** where the glyph starts on the baseline, in page space, and its text rendering matrix */
  origin: [number, number];
  /** the hit box's four corners in page space (it may be rotated) */
  quad: [number, number][];
  /** where the glyph's advance ends on the baseline, in page space */
  end: [number, number];
  trm: M;
  /** advance in units of 1/1000 text space per font size, as a TJ number would cancel it */
  cancel: number;
};

/** One element of a text-showing operator: a string's glyphs, or a TJ position adjustment. */
export type ShowPart = { glyphs: Glyph[]; hex: boolean } | { adjust: number };

const n = (t: Tok | undefined) => (t && t.k === "num" ? t.v : 0);

export class Machine {
  gs: GState;
  private stack: GState[] = [];
  tm: M = [1, 0, 0, 1, 0, 0];
  tlm: M = [1, 0, 0, 1, 0, 0];
  /** the current path's box in page space (control points included) */
  pathBox: Rect = EMPTY;
  pathStart: number | null = null;
  clipPending = false;

  constructor(readonly ctx: PDFContext, readonly fonts: FontCache, readonly resources: PDFDict | undefined, ctm: M) {
    this.gs = new GState(ctm);
  }

  /** Scale of the CTM (for line widths): the square root of its area factor. */
  scale(): number {
    const m = this.gs.ctm;
    return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  }

  private addPt(x: number, y: number) {
    const [px, py] = apply(this.gs.ctm, x, y);
    this.pathBox = union(this.pathBox, { x0: px, y0: py, x1: px, y1: py });
  }

  /** Path construction (m l c v y h re). Returns true when the operator was one. */
  pathOp(op: Op, index: number): boolean {
    const a = op.args;
    switch (op.op) {
      case "m": case "l":
        if (this.pathStart === null) this.pathStart = index;
        this.addPt(n(a[0]), n(a[1]));
        return true;
      case "c":
        if (this.pathStart === null) this.pathStart = index;
        this.addPt(n(a[0]), n(a[1])); this.addPt(n(a[2]), n(a[3])); this.addPt(n(a[4]), n(a[5]));
        return true;
      case "v": case "y":
        if (this.pathStart === null) this.pathStart = index;
        this.addPt(n(a[0]), n(a[1])); this.addPt(n(a[2]), n(a[3]));
        return true;
      case "h":
        return true;
      case "re": {
        if (this.pathStart === null) this.pathStart = index;
        const x = n(a[0]), y = n(a[1]), w = n(a[2]), h = n(a[3]);
        this.addPt(x, y); this.addPt(x + w, y); this.addPt(x, y + h); this.addPt(x + w, y + h);
        return true;
      }
      case "W": case "W*":
        this.clipPending = true;
        return true;
    }
    return false;
  }

  /** The painted box of the current path for a painting operator (stroke width included), then the path is reset. */
  endPath(op: string): { box: Rect; stroke: boolean; fill: boolean; clip: boolean; start: number | null } {
    const stroke = op === "S" || op === "s" || op === "B" || op === "B*" || op === "b" || op === "b*";
    const fill = op === "f" || op === "F" || op === "f*" || op === "B" || op === "B*" || op === "b" || op === "b*";
    let box = this.pathBox;
    if (stroke) {
      const e = (Math.max(this.gs.lw, 0.1) * this.scale()) / 2;
      box = { x0: box.x0 - e, y0: box.y0 - e, x1: box.x1 + e, y1: box.y1 + e };
    }
    const out = { box, stroke, fill, clip: this.clipPending, start: this.pathStart };
    this.pathBox = EMPTY;
    this.pathStart = null;
    this.clipPending = false;
    return out;
  }

  /** State operators: q Q cm w gs and the text state and positioning operators (not the showing ones). */
  exec(op: Op) {
    const a = op.args, g = this.gs;
    switch (op.op) {
      case "q": this.stack.push(g.clone()); break;
      case "Q": if (this.stack.length) this.gs = this.stack.pop()!; break;
      case "cm": g.ctm = mul([n(a[0]), n(a[1]), n(a[2]), n(a[3]), n(a[4]), n(a[5])], g.ctm); break;
      case "w": g.lw = n(a[0]); break;
      case "gs": this.extGState(a[0]); break;
      case "BT": this.tm = [1, 0, 0, 1, 0, 0]; this.tlm = [1, 0, 0, 1, 0, 0]; break;
      case "g": { const v = n(a[0]); g.fill = [v, v, v]; g.fillN = 1; break; }
      case "rg": g.fill = [n(a[0]), n(a[1]), n(a[2])]; g.fillN = 3; break;
      case "k": g.fill = cmyk(n(a[0]), n(a[1]), n(a[2]), n(a[3])); g.fillN = 4; break;
      case "cs": {
        const nm = a[0]?.k === "name" ? a[0].v : "";
        const named = nm && getDict(this.ctx, this.resources, "ColorSpace")?.get(PDFName.of(nm));
        g.fillN = named ? components(this.ctx, named, this.resources).n || 1 : components(this.ctx, PDFName.of(nm), this.resources).n || 1;
        g.fill = [0, 0, 0];
        break;
      }
      case "sc": case "scn": {
        const v = a.filter((t) => t.k === "num").map((t) => n(t));
        if (v.length === 1) g.fill = [v[0], v[0], v[0]];
        else if (v.length === 3) g.fill = [v[0], v[1], v[2]];
        else if (v.length === 4) g.fill = cmyk(v[0], v[1], v[2], v[3]);
        break;
      }
      case "Tc": g.tc = n(a[0]); break;
      case "Tw": g.tw = n(a[0]); break;
      case "Tz": g.th = n(a[0]) / 100; break;
      case "TL": g.tl = n(a[0]); break;
      case "Ts": g.ts = n(a[0]); break;
      case "Tr": g.tr = n(a[0]); break;
      case "Tf": {
        g.fs = n(a[1]);
        const f = a[0]?.k === "name" ? this.fontRes(a[0].v) : undefined;
        g.font = f;
        break;
      }
      case "Td": this.tlm = mul([1, 0, 0, 1, n(a[0]), n(a[1])], this.tlm); this.tm = this.tlm; break;
      case "TD": g.tl = -n(a[1]); this.tlm = mul([1, 0, 0, 1, n(a[0]), n(a[1])], this.tlm); this.tm = this.tlm; break;
      case "Tm": this.tlm = [n(a[0]), n(a[1]), n(a[2]), n(a[3]), n(a[4]), n(a[5])]; this.tm = this.tlm; break;
      case "T*": this.nextLine(); break;
      case "'": this.nextLine(); break;
      case "\"": g.tw = n(a[0]); g.tc = n(a[1]); this.nextLine(); break;
    }
  }

  private nextLine() {
    this.tlm = mul([1, 0, 0, 1, 0, -this.gs.tl], this.tlm);
    this.tm = this.tlm;
  }

  private extGState(t: Tok | undefined) {
    if (t?.k !== "name") return;
    const d = getDict(this.ctx, getDict(this.ctx, this.resources, "ExtGState"), t.v);
    if (!d) return;
    const lw = get(this.ctx, d, "LW");
    if (lw instanceof PDFNumber) this.gs.lw = lw.asNumber();
    const font = get(this.ctx, d, "Font");
    if (font instanceof PDFArray && font.size() === 2) {
      this.gs.font = this.fonts.get(font.get(0));
      const sz = resolve(this.ctx, font.get(1));
      if (sz instanceof PDFNumber) this.gs.fs = sz.asNumber();
    }
  }

  fontRes(nm: string): FontInfo | undefined {
    const fd = getDict(this.ctx, this.resources, "Font");
    return fd ? this.fonts.get(fd.get(PDFName.of(nm))) : undefined;
  }

  /** The glyphs of a text-showing operator, measured, with the text matrix advanced past them. */
  show(op: Op): ShowPart[] {
    const g = this.gs, f = g.font;
    const parts: ShowPart[] = [];
    const items: Tok[] = op.op === "TJ" ? (op.args[0]?.k === "arr" ? op.args[0].v : []) : [op.args[op.args.length - 1]].filter(Boolean) as Tok[];
    for (const it of items) {
      if (it.k === "num") {
        const d = (-it.v / 1000) * g.fs;
        this.tm = mul(f?.vertical ? [1, 0, 0, 1, 0, d] : [1, 0, 0, 1, d * g.th, 0], this.tm);
        parts.push({ adjust: it.v });
        continue;
      }
      if (it.k !== "str") continue;
      const glyphs: Glyph[] = [];
      if (!f) { parts.push({ glyphs, hex: it.hex }); continue; }
      for (const code of f.codes(it.b)) {
        const trm = mul([g.fs * g.th, 0, 0, g.fs, 0, g.ts], mul(this.tm, g.ctm));
        const spacing = g.tc + (f.isSpace(code) ? g.tw : 0);
        let box: Rect, hit: Rect, cancel: number, quad: [number, number][], end: [number, number];
        if (f.vertical) {
          const v = f.vmetrics(code), w0 = f.width(code);
          box = boundsOf(trm, -v.vx, v.w1, -v.vx + w0, 0);
          hit = box;
          quad = [apply(trm, -v.vx, v.w1), apply(trm, -v.vx + w0, v.w1), apply(trm, -v.vx + w0, 0), apply(trm, -v.vx, 0)];
          end = apply(trm, 0, v.w1);
          const ty = v.w1 * g.fs + spacing;
          cancel = g.fs ? (-ty / g.fs) * 1000 : 0;
          this.tm = mul([1, 0, 0, 1, 0, ty], this.tm);
        } else {
          const w0 = f.width(code);
          box = boundsOf(trm, 0, f.descent, w0, f.ascent);
          const inset = w0 * 0.1;
          const right = Math.max(inset, w0 - inset);
          hit = boundsOf(trm, inset, f.descent, right, f.ascent);
          quad = [apply(trm, inset, f.descent), apply(trm, right, f.descent), apply(trm, right, f.ascent), apply(trm, inset, f.ascent)];
          end = apply(trm, w0, 0);
          const tx = (w0 * g.fs + spacing) * g.th;
          cancel = g.fs && g.th ? (-tx / (g.fs * g.th)) * 1000 : 0;
          this.tm = mul([1, 0, 0, 1, tx, 0], this.tm);
        }
        glyphs.push({ code, box, hit, quad, end, cancel, origin: apply(trm, 0, 0), trm });
      }
      parts.push({ glyphs, hex: it.hex });
    }
    return parts;
  }
}


/** Where an XObject is drawn: its unit square (images) or its box (forms) in page space. */
export function imageBox(ctm: M): Rect {
  return boundsOf(ctm, 0, 0, 1, 1);
}
