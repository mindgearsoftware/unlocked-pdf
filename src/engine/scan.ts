/**
 * What a page draws, as the editor needs it: lines of text (with the font, size, colour and baseline they were
 * written with, and the box of every character), images and vector drawings. Form XObjects are followed.
 */
import { PDFContext, PDFDict, PDFName, PDFStream } from "pdf-lib";
import { boundsOf, getArray, getDict, isEmpty, mul, nameOf, nums, resolve, streamBytes, union, EMPTY, type M, type Rect } from "./cos";
import { FontCache, FontInfo } from "./fonts";
import { imageBox, Machine } from "./interp";
import { parseOps } from "./lexer";

export type Char = { ch: string; box: Rect };
export type Line = {
  chars: Char[];
  box: Rect;
  font: FontInfo;
  size: number;
  color: [number, number, number];
  origin: [number, number];
  /** character and word spacing in points (at the line's size), horizontal scaling */
  spacing: number;
  words: number;
  scale: number;
  dir: [number, number];
  /** where the next character would go if the line went on (along the direction) */
  end: number;
};
export type Shape = { kind: "image" | "path"; box: Rect };

export class Scanner {
  lines: Line[] = [];
  shapes: Shape[] = [];
  private cur: Line | null = null;

  constructor(readonly ctx: PDFContext, readonly fonts: FontCache) {}

  run(ops: ReturnType<typeof parseOps>, res: PDFDict | undefined, ctm: M, depth = 0) {
    const m = new Machine(this.ctx, this.fonts, res, ctm);
    for (const op of ops) {
      if (m.pathOp(op, 0)) continue;
      switch (op.op) {
        case "S": case "s": case "f": case "F": case "f*": case "B": case "B*": case "b": case "b*": {
          const p = m.endPath(op.op);
          if (!isEmpty(p.box)) this.shapes.push({ kind: "path", box: p.box });
          continue;
        }
        case "n": m.endPath("n"); continue;
        case "Tj": case "TJ": case "'": case "\"": {
          if (op.op === "'" || op.op === "\"") m.exec(op);
          const g = m.gs, f = g.font;
          for (const part of m.show(op)) {
            if (!("glyphs" in part) || !f) continue;
            for (const gl of part.glyphs) this.addChar(f.unicode(gl.code) ?? "\ufffd", gl.box, gl.origin, gl.end, gl.trm, f, g.fs, g.tc, g.tw, g.th, g.fill);
          }
          continue;
        }
        case "Do": {
          const nm = op.args[0]?.k === "name" ? op.args[0].v : "";
          const xo = resolve(this.ctx, getDict(this.ctx, res, "XObject")?.get(PDFName.of(nm)));
          if (!(xo instanceof PDFStream)) continue;
          const sub = nameOf(xo.dict.get(PDFName.of("Subtype")));
          if (sub === "Image") this.shapes.push({ kind: "image", box: imageBox(m.gs.ctm) });
          else if (sub === "Form" && depth < 12) {
            const fm = nums(this.ctx, getArray(this.ctx, xo.dict, "Matrix"));
            const data = streamBytes(xo);
            if (data) this.run(parseOps(data), getDict(this.ctx, xo.dict, "Resources") ?? res, mul(fm.length === 6 ? (fm as M) : [1, 0, 0, 1, 0, 0], m.gs.ctm), depth + 1);
          }
          continue;
        }
        case "BI":
          this.shapes.push({ kind: "image", box: imageBox(m.gs.ctm) });
          continue;
        case "ET":
          this.cur = null;
          m.exec(op);
          continue;
      }
      m.exec(op);
    }
  }

  private addChar(ch: string, box: Rect, origin: [number, number], end: [number, number], trm: M, f: FontInfo, fs: number, tc: number, tw: number, th: number, color: [number, number, number]) {
    const sy = Math.hypot(trm[2], trm[3]);
    const sx = Math.hypot(trm[0], trm[1]);
    const size = sy || Math.abs(fs);
    const dir: [number, number] = sx ? [trm[0] / sx, trm[1] / sx] : [1, 0];
    const L = this.cur;
    const advance = Math.hypot(end[0] - origin[0], end[1] - origin[1]);
    if (L && f.vertical === false) {
      const dx = origin[0] - L.origin[0], dy = origin[1] - L.origin[1];
      const along = dx * L.dir[0] + dy * L.dir[1];
      const across = -dx * L.dir[1] + dy * L.dir[0];
      const sameDir = Math.abs(dir[0] * L.dir[0] + dir[1] * L.dir[1] - 1) < 0.01;
      const gap = along - L.end;
      if (sameDir && Math.abs(across) < 0.4 * Math.max(size, L.size) && gap > -0.6 * L.size && gap < 2.5 * L.size) {
        const last = L.chars[L.chars.length - 1]?.ch;
        if (gap > 0.2 * L.size && last !== " " && ch !== " ") L.chars.push({ ch: " ", box: EMPTY });
        L.chars.push({ ch, box });
        L.box = union(L.box, box);
        L.end = Math.max(L.end, along + advance);
        return;
      }
    }
    const line: Line = {
      chars: [{ ch, box }], box, font: f, size, color, origin,
      // Tc and Tw are in unscaled text space: at the line's size (fs × sy) they are tc × sy
      spacing: tc * (sy / (Math.abs(fs) || 1)),
      words: tw * (sy / (Math.abs(fs) || 1)),
      scale: sy ? sx / sy : th,
      dir, end: advance,
    };
    this.lines.push(line);
    this.cur = line;
  }

  /** The page's content, in page space (`ctm` maps the page's PDF space to it). */
  static page(ctx: PDFContext, fonts: FontCache, content: Uint8Array, res: PDFDict | undefined, ctm: M): Scanner {
    const s = new Scanner(ctx, fonts);
    s.run(parseOps(content), res, ctm);
    for (const l of s.lines) {
      // trailing and leading spaces carry no box: a line is as wide as its letters
      let b = EMPTY;
      for (const c of l.chars) if (c.ch.trim() && !isEmpty(c.box)) b = union(b, c.box);
      if (!isEmpty(b)) l.box = b;
    }
    return s;
  }
}

export const lineText = (l: Line) => l.chars.map((c) => c.ch).join("");
export { boundsOf };
