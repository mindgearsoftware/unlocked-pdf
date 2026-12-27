/**
 * What the engine needs to know about a PDF font to follow text in a content stream: how a string splits into
 * character codes, the advance of each code, its vertical extent, and the Unicode text (from ToUnicode or the
 * encoding). Simple fonts (Type1, TrueType, Type3) and composite fonts (Type0 with a CID font) are covered.
 */
import { Encodings, Font as StdFont } from "@pdf-lib/standard-fonts";
import { PDFArray, PDFContext, PDFDict, PDFName, PDFNumber, PDFObject, PDFRef, PDFStream } from "pdf-lib";
import { glyphUnicode, UNICODE_TO_GLYPH } from "./agl";
import { dictOf, get, getArray, getDict, getName, getNum, nameOf, nums, resolve, streamBytes } from "./cos";
import { MAC_ROMAN, STANDARD, WIN_ANSI } from "./encodings";
import { Lexer, type Tok } from "./lexer";

export type Code = { code: number; len: number; bytes: Uint8Array };

export type CMap = {
  ranges: { len: number; lo: number; hi: number }[];
  cids: { lo: number; hi: number; cid: number; len: number }[];
  uni: Map<number, string>;
  vertical: boolean;
  identity: boolean;
};

const STD14: Record<string, string> = {
  Helvetica: "Helvetica", "Helvetica-Bold": "Helvetica-Bold", "Helvetica-Oblique": "Helvetica-Oblique", "Helvetica-BoldOblique": "Helvetica-BoldOblique",
  Arial: "Helvetica", "Arial-Bold": "Helvetica-Bold", "Arial,Bold": "Helvetica-Bold", "Arial-Italic": "Helvetica-Oblique", "Arial,Italic": "Helvetica-Oblique", "Arial-BoldItalic": "Helvetica-BoldOblique", "Arial,BoldItalic": "Helvetica-BoldOblique",
  ArialMT: "Helvetica", "Arial-BoldMT": "Helvetica-Bold", "Arial-ItalicMT": "Helvetica-Oblique", "Arial-BoldItalicMT": "Helvetica-BoldOblique",
  "Times-Roman": "Times-Roman", "Times-Bold": "Times-Bold", "Times-Italic": "Times-Italic", "Times-BoldItalic": "Times-BoldItalic",
  TimesNewRoman: "Times-Roman", "TimesNewRoman,Bold": "Times-Bold", "TimesNewRoman,Italic": "Times-Italic", "TimesNewRoman,BoldItalic": "Times-BoldItalic",
  TimesNewRomanPSMT: "Times-Roman", "TimesNewRomanPS-BoldMT": "Times-Bold", "TimesNewRomanPS-ItalicMT": "Times-Italic", "TimesNewRomanPS-BoldItalicMT": "Times-BoldItalic",
  Courier: "Courier", "Courier-Bold": "Courier-Bold", "Courier-Oblique": "Courier-Oblique", "Courier-BoldOblique": "Courier-BoldOblique",
  CourierNew: "Courier", "CourierNew,Bold": "Courier-Bold", "CourierNewPSMT": "Courier",
  Symbol: "Symbol", ZapfDingbats: "ZapfDingbats",
};

/** The standard-14 font a BaseFont name stands for (subset prefix "ABCDEF+" dropped), if any. */
export function standardName(base: string | undefined): string | undefined {
  if (!base) return undefined;
  return STD14[base.replace(/^[A-Z]{6}\+/, "")];
}

const stdCache = new Map<string, StdFont>();
export function std(nameStd: string): StdFont {
  let f = stdCache.get(nameStd);
  if (!f) { f = StdFont.load(nameStd as never); stdCache.set(nameStd, f); }
  return f;
}

const bytesToNum = (b: Uint8Array) => { let v = 0; for (const x of b) v = v * 256 + x; return v; };

function utf16(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
  if (b.length % 2) s += String.fromCharCode(b[b.length - 1]);
  return s;
}

/** Parses a CMap (ToUnicode or an embedded encoding CMap). */
export function parseCMap(data: Uint8Array): CMap {
  const cm: CMap = { ranges: [], cids: [], uni: new Map(), vertical: false, identity: false };
  const lx = new Lexer(data);
  const stack: Tok[] = [];
  let mode = "";
  for (;;) {
    const t = lx.next();
    if (!t) break;
    if ("op" in t) {
      const op = t.op;
      if (op.startsWith("begin")) { mode = op; stack.length = 0; continue; }
      if (op === "def" && stack.length >= 2) {
        const k = stack[stack.length - 2], v = stack[stack.length - 1];
        if (k.k === "name" && k.v === "WMode" && v.k === "num") cm.vertical = v.v === 1;
      }
      if (op === "usecmap") {
        const n = stack[stack.length - 1];
        if (n?.k === "name" && /^Identity-[HV]$/.test(n.v)) { cm.identity = true; cm.vertical ||= n.v.endsWith("V"); }
      }
      if (op.startsWith("end")) {
        if (mode === "begincodespacerange") {
          for (let i = 0; i + 1 < stack.length; i += 2) {
            const a = stack[i], b = stack[i + 1];
            if (a.k === "str" && b.k === "str") cm.ranges.push({ len: a.b.length, lo: bytesToNum(a.b), hi: bytesToNum(b.b) });
          }
        } else if (mode === "beginbfchar") {
          for (let i = 0; i + 1 < stack.length; i += 2) {
            const a = stack[i], b = stack[i + 1];
            if (a.k === "str" && b.k === "str") cm.uni.set(bytesToNum(a.b), utf16(b.b));
            else if (a.k === "str" && b.k === "name") { const u = glyphUnicode(b.v); if (u !== undefined) cm.uni.set(bytesToNum(a.b), String.fromCodePoint(u)); }
          }
        } else if (mode === "beginbfrange") {
          for (let i = 0; i + 2 < stack.length; i += 3) {
            const a = stack[i], b = stack[i + 1], d = stack[i + 2];
            if (a.k !== "str" || b.k !== "str") continue;
            const lo = bytesToNum(a.b), hi = Math.min(bytesToNum(b.b), lo + 65535);
            if (d.k === "str") {
              const base = d.b.slice();
              for (let c = lo; c <= hi; c++) {
                cm.uni.set(c, utf16(base));
                // increment the last byte (with carry), per the CMap rules
                for (let j = base.length - 1; j >= 0; j--) { base[j] = (base[j] + 1) & 255; if (base[j] !== 0) break; }
              }
            } else if (d.k === "arr") {
              d.v.forEach((x, j) => { if (x.k === "str" && lo + j <= hi) cm.uni.set(lo + j, utf16(x.b)); });
            }
          }
        } else if (mode === "begincidrange") {
          for (let i = 0; i + 2 < stack.length; i += 3) {
            const a = stack[i], b = stack[i + 1], d = stack[i + 2];
            if (a.k === "str" && b.k === "str" && d.k === "num") cm.cids.push({ lo: bytesToNum(a.b), hi: bytesToNum(b.b), cid: d.v, len: a.b.length });
          }
        } else if (mode === "begincidchar") {
          for (let i = 0; i + 1 < stack.length; i += 2) {
            const a = stack[i], d = stack[i + 1];
            if (a.k === "str" && d.k === "num") cm.cids.push({ lo: bytesToNum(a.b), hi: bytesToNum(a.b), cid: d.v, len: a.b.length });
          }
        }
        mode = "";
        stack.length = 0;
        continue;
      }
      stack.length = 0;
      continue;
    }
    stack.push(t);
  }
  return cm;
}

export class FontInfo {
  readonly subtype: string;
  readonly baseFont: string;
  readonly composite: boolean;
  readonly vertical: boolean;
  /** units of text space per unit of font size */
  readonly ascent: number;
  readonly descent: number;
  readonly std?: string;
  /** glyph names by code (simple fonts) */
  readonly names: string[] = new Array(256).fill("");
  private widths = new Map<number, number>();
  private missing = 0;
  private dw = 1;
  private w2 = new Map<number, [number, number, number]>();
  private dw2: [number, number] = [0.88, -1];
  private cmap?: CMap;
  private toUni?: CMap;
  private fontMatrixA = 0.001;
  /** Type3 glyph procedures exist for these names */
  readonly descriptor?: PDFDict;
  readonly cidFont?: PDFDict;

  constructor(readonly ctx: PDFContext, readonly dict: PDFDict, readonly ref?: PDFRef) {
    this.subtype = getName(ctx, dict, "Subtype") ?? "Type1";
    this.baseFont = getName(ctx, dict, "BaseFont") ?? "";
    this.composite = this.subtype === "Type0";
    const tu = get(ctx, dict, "ToUnicode");
    if (tu instanceof PDFStream) { const b = streamBytes(tu); if (b) this.toUni = parseCMap(b); }

    if (this.composite) {
      const desc = getArray(ctx, dict, "DescendantFonts");
      this.cidFont = desc ? dictOf(ctx, desc.get(0)) : undefined;
      this.descriptor = getDict(ctx, this.cidFont, "FontDescriptor");
      const enc = get(ctx, dict, "Encoding");
      const encName = nameOf(enc);
      if (encName) {
        this.cmap = { ranges: [{ len: 2, lo: 0, hi: 0xffff }], cids: [], uni: new Map(), vertical: encName.endsWith("-V"), identity: /^Identity-[HV]$/.test(encName) };
        if (!this.cmap.identity) this.cmap.identity = true; // predefined CMaps: read as two-byte codes = CIDs (see docs/motor.md)
      } else if (enc instanceof PDFStream) {
        const b = streamBytes(enc);
        this.cmap = b ? parseCMap(b) : undefined;
        if (this.cmap && !this.cmap.ranges.length) this.cmap.ranges.push({ len: 2, lo: 0, hi: 0xffff });
      }
      this.cmap ??= { ranges: [{ len: 2, lo: 0, hi: 0xffff }], cids: [], uni: new Map(), vertical: false, identity: true };
      this.vertical = this.cmap.vertical;
      this.dw = getNum(ctx, this.cidFont, "DW", 1000) / 1000;
      const W = getArray(ctx, this.cidFont, "W");
      if (W) this.readW(W);
      const dw2 = nums(ctx, getArray(ctx, this.cidFont, "DW2"));
      if (dw2.length === 2) this.dw2 = [dw2[0] / 1000, dw2[1] / 1000];
      const W2 = getArray(ctx, this.cidFont, "W2");
      if (W2) this.readW2(W2);
    } else {
      this.vertical = false;
      this.descriptor = getDict(ctx, dict, "FontDescriptor");
      this.std = this.descriptor && (get(ctx, this.descriptor, "FontFile") || get(ctx, this.descriptor, "FontFile2") || get(ctx, this.descriptor, "FontFile3"))
        ? undefined : standardName(this.baseFont);
      if (this.subtype === "Type3") {
        const fm = nums(ctx, getArray(ctx, dict, "FontMatrix"));
        if (fm.length === 6) this.fontMatrixA = fm[0];
      }
      this.readEncoding();
      const first = getNum(ctx, dict, "FirstChar", 0);
      const W = getArray(ctx, dict, "Widths");
      const k = this.subtype === "Type3" ? this.fontMatrixA : 0.001;
      if (W) nums(ctx, W).forEach((w, i) => this.widths.set(first + i, w * k));
      this.missing = getNum(ctx, this.descriptor, "MissingWidth", 0) * k;
      if (!W && this.std) {
        const f = std(this.std);
        for (let c = 0; c < 256; c++) {
          const n = this.names[c];
          const w = n ? f.getWidthOfGlyph(n) : undefined;
          if (typeof w === "number") this.widths.set(c, w / 1000);
        }
      }
    }

    // vertical extent: the descriptor's ascent/descent, else the font box, else a typical Latin face
    let asc = getNum(ctx, this.descriptor, "Ascent", 0), dsc = getNum(ctx, this.descriptor, "Descent", 0);
    if (this.subtype === "Type3") {
      const bb = nums(ctx, getArray(ctx, dict, "FontBBox"));
      if (bb.length === 4) { asc = bb[3] * this.fontMatrixA * 1000; dsc = bb[1] * this.fontMatrixA * 1000; }
    }
    if (!(asc > 0)) {
      const bb = nums(ctx, getArray(ctx, this.descriptor, "FontBBox"));
      if (bb.length === 4 && bb[3] > 0) { asc = bb[3]; dsc = Math.min(0, bb[1]); }
      else if (this.std) { const f = std(this.std); asc = (f.Ascender as number) || 718; dsc = (f.Descender as number) || -207; }
      else { asc = 800; dsc = -200; }
    }
    if (dsc > 0) dsc = -dsc;
    this.ascent = Math.min(asc, 1500) / 1000;
    this.descent = Math.max(dsc, -800) / 1000;
  }

  private readW(W: PDFArray) {
    const a = W.asArray().map((x) => resolve(this.ctx, x));
    for (let i = 0; i < a.length;) {
      const first = a[i];
      if (!(first instanceof PDFNumber)) { i++; continue; }
      const next = a[i + 1];
      if (next instanceof PDFArray) {
        nums(this.ctx, next).forEach((w, j) => this.widths.set(first.asNumber() + j, w / 1000));
        i += 2;
      } else if (next instanceof PDFNumber && a[i + 2] instanceof PDFNumber) {
        const lo = first.asNumber(), hi = Math.min(next.asNumber(), lo + 65535), w = (a[i + 2] as PDFNumber).asNumber() / 1000;
        for (let c = lo; c <= hi; c++) this.widths.set(c, w);
        i += 3;
      } else i++;
    }
  }

  private readW2(W2: PDFArray) {
    const a = W2.asArray().map((x) => resolve(this.ctx, x));
    for (let i = 0; i < a.length;) {
      const first = a[i];
      if (!(first instanceof PDFNumber)) { i++; continue; }
      const next = a[i + 1];
      if (next instanceof PDFArray) {
        const v = nums(this.ctx, next);
        for (let j = 0; j + 2 < v.length; j += 3) this.w2.set(first.asNumber() + j / 3, [v[j] / 1000, v[j + 1] / 1000, v[j + 2] / 1000]);
        i += 2;
      } else if (next instanceof PDFNumber && a.length > i + 4) {
        const lo = first.asNumber(), hi = Math.min(next.asNumber(), lo + 65535);
        const v = [2, 3, 4].map((k) => (a[i + k] instanceof PDFNumber ? (a[i + k] as PDFNumber).asNumber() / 1000 : 0));
        for (let c = lo; c <= hi; c++) this.w2.set(c, [v[0], v[1], v[2]]);
        i += 5;
      } else i++;
    }
  }

  private readEncoding() {
    const ctx = this.ctx;
    const enc = get(ctx, this.dict, "Encoding");
    let base: string[] | undefined;
    const baseName = nameOf(enc) ?? (enc instanceof PDFDict ? getName(ctx, enc, "BaseEncoding") : undefined);
    if (baseName === "WinAnsiEncoding") base = WIN_ANSI;
    else if (baseName === "MacRomanEncoding") base = MAC_ROMAN;
    else if (baseName === "StandardEncoding") base = STANDARD;
    if (!base) {
      if (this.std === "Symbol" || this.std === "ZapfDingbats") {
        const e = this.std === "Symbol" ? Encodings.Symbol : Encodings.ZapfDingbats;
        const map = (e as unknown as { unicodeMappings: Record<number, [number, string]> }).unicodeMappings;
        for (const k of Object.keys(map)) { const [code, n] = map[Number(k)]; this.names[code] = n; }
      } else if (this.std || this.subtype === "Type1") base = STANDARD;
      else base = STANDARD;
    }
    if (base) for (let c = 0; c < 256; c++) this.names[c] ||= base[c];
    if (enc instanceof PDFDict) {
      const diff = getArray(ctx, enc, "Differences");
      if (diff) {
        let code = 0;
        for (const x of diff.asArray()) {
          const v = resolve(ctx, x);
          if (v instanceof PDFNumber) code = v.asNumber();
          else if (v instanceof PDFName) { if (code >= 0 && code < 256) this.names[code] = v.decodeText(); code++; }
        }
      }
    }
  }

  /** Splits a string of a text-showing operator into character codes. */
  codes(b: Uint8Array): Code[] {
    const out: Code[] = [];
    if (!this.composite) {
      for (let i = 0; i < b.length; i++) out.push({ code: b[i], len: 1, bytes: b.subarray(i, i + 1) });
      return out;
    }
    const ranges = this.cmap!.ranges;
    for (let i = 0; i < b.length;) {
      let matched = 0;
      for (let n = 1; n <= 4 && i + n <= b.length && !matched; n++) {
        const v = bytesToNum(b.subarray(i, i + n));
        if (ranges.some((r) => r.len === n && v >= r.lo && v <= r.hi)) matched = n;
      }
      if (!matched) {
        // no codespace range matches: take the shortest range length (as viewers do)
        matched = Math.min(b.length - i, ranges.length ? Math.min(...ranges.map((r) => r.len)) : 2);
      }
      out.push({ code: bytesToNum(b.subarray(i, i + matched)), len: matched, bytes: b.subarray(i, i + matched) });
      i += matched;
    }
    return out;
  }

  cid(c: Code): number {
    const cm = this.cmap;
    if (!cm || cm.identity || !cm.cids.length) return c.code;
    for (const r of cm.cids) if (r.len === c.len && c.code >= r.lo && c.code <= r.hi) return r.cid + (c.code - r.lo);
    return 0;
  }

  /** Horizontal advance (w0) of a code, in text-space units per unit of font size. */
  width(c: Code): number {
    if (this.composite) {
      const w = this.widths.get(this.cid(c));
      return w ?? this.dw;
    }
    const w = this.widths.get(c.code);
    return w ?? this.missing;
  }

  /** Vertical advance (w1) and the position vector (vx, vy) of a code in vertical writing. */
  vmetrics(c: Code): { w1: number; vx: number; vy: number } {
    const cid = this.cid(c);
    const v = this.w2.get(cid);
    if (v) return { w1: v[0], vx: v[1], vy: v[2] };
    return { w1: this.dw2[1], vx: this.width(c) / 2, vy: this.dw2[0] };
  }

  /** The Unicode text of a code, if known. */
  unicode(c: Code): string | undefined {
    const u = this.toUni?.uni.get(c.code);
    if (u !== undefined) return u;
    if (!this.composite) {
      const n = this.names[c.code];
      const cp = n ? glyphUnicode(n) : undefined;
      if (cp !== undefined) return String.fromCodePoint(cp);
    }
    return undefined;
  }

  /** Unicode → code (inverse of `unicode`), over every code the font maps. */
  inverse(): Map<string, Code> {
    const out = new Map<string, Code>();
    if (this.toUni) {
      const len = this.composite ? (this.cmap?.ranges[0]?.len ?? 2) : 1;
      for (const [code, s] of this.toUni.uni) {
        if (!out.has(s)) {
          const bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) bytes[len - 1 - i] = (code >> (8 * i)) & 255;
          out.set(s, { code, len, bytes });
        }
      }
    }
    if (!this.composite) {
      for (let c = 0; c < 256; c++) {
        const n = this.names[c];
        const cp = n ? glyphUnicode(n) : undefined;
        if (cp === undefined) continue;
        const s = String.fromCodePoint(cp);
        if (!out.has(s)) out.set(s, { code: c, len: 1, bytes: Uint8Array.of(c) });
      }
    }
    return out;
  }

  /** Whether a code advances by the word spacing (single-byte code 32). */
  isSpace(c: Code): boolean {
    return c.len === 1 && c.code === 32;
  }
}

export { UNICODE_TO_GLYPH };

/** Font infos by dictionary, so a font used on many pages is read once. */
export class FontCache {
  private map = new WeakMap<PDFDict, FontInfo>();
  constructor(private ctx: PDFContext) {}
  get(o: PDFObject | undefined): FontInfo | undefined {
    const d = dictOf(this.ctx, o);
    if (!d) return undefined;
    let f = this.map.get(d);
    if (!f) { f = new FontInfo(this.ctx, d, o instanceof PDFRef ? o : undefined); this.map.set(d, f); }
    return f;
  }
}
