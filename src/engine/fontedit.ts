/**
 * Editing text in the font it was written in. For a font used on a page this finds:
 *  - which characters the font can write (its encoding, its ToUnicode map, and, when the font is embedded, whether
 *    the glyph is really in the embedded program: subsets keep only the letters the document used);
 *  - a font file the browser can load (FontFace) with exactly those glyphs, mapped to Unicode, with the PDF's own
 *    widths, so the edit box shows the text the way the PDF will;
 *  - the closest of the bundled fonts (Liberation Sans, Serif or Mono, same weight and slant) for the letters the
 *    original cannot write, used both on screen and in the exported PDF.
 */
import { PDFContext, PDFDict, PDFName, PDFNumber, PDFStream } from "pdf-lib";
import { glyphUnicode } from "./agl";
import { get, getArray, getDict, getName, getNum, nameOf, nums, resolve, streamBytes } from "./cos";
import { MAC_ROMAN, STANDARD, WIN_ANSI } from "./encodings";
import { FontInfo, std, type Code } from "./fonts";
import {
  buildCmap, buildHead, buildHhea, buildHmtx, buildMaxp05, buildName, buildOS2, buildPost, i16, readCff, readCmap, readSfnt,
  u16, writeSfnt, type Metrics, type Tables,
} from "./sfnt";
import { FONT_ASCENT, FONT_DESCENT, type FontStyle } from "./types";

export type Program = { kind: "truetype" | "cff" | "opentype" | "type1"; data: Uint8Array };

export function program(ctx: PDFContext, f: FontInfo): Program | undefined {
  const d = f.descriptor;
  if (!d) return undefined;
  const ff2 = get(ctx, d, "FontFile2");
  if (ff2 instanceof PDFStream) { const b = streamBytes(ff2); if (b) return { kind: "truetype", data: b }; }
  const ff3 = get(ctx, d, "FontFile3");
  if (ff3 instanceof PDFStream) {
    const b = streamBytes(ff3);
    const sub = getName(ctx, ff3.dict, "Subtype");
    if (b) return { kind: sub === "OpenType" ? "opentype" : "cff", data: b };
  }
  const ff = get(ctx, d, "FontFile");
  if (ff instanceof PDFStream) { const b = streamBytes(ff); if (b) return { kind: "type1", data: b }; }
  return undefined;
}

/** The style of a font, from its name and descriptor: which bundled font is closest. */
export function styleOf(ctx: PDFContext, f: FontInfo): FontStyle {
  const name = f.baseFont.replace(/^[A-Z]{6}\+/, "");
  const flags = getNum(ctx, f.descriptor, "Flags", 0);
  const weight = getNum(ctx, f.descriptor, "FontWeight", 0);
  const angle = getNum(ctx, f.descriptor, "ItalicAngle", 0);
  const bold = /bold|black|heavy|semibold|demi/i.test(name) || weight >= 600 || (flags & (1 << 18)) !== 0;
  const italic = /italic|oblique|kursiv/i.test(name) || (flags & 64) !== 0 || angle !== 0;
  const mono = /courier|mono|consol|fixed/i.test(name) || (flags & 1) !== 0;
  const serif = !mono && (/times|serif|roman|georgia|garamond|cambria|book|minion|palatino|caslon|bodoni|century/i.test(name) && !/sans/i.test(name) || (flags & 2) !== 0);
  return { bold, italic, kind: mono ? "mono" : serif ? "serif" : "sans" };
}

/** The bundled font for a style: the file name in fonts/liberation/. */
export function fallbackFile(s: FontStyle): string {
  const fam = s.kind === "mono" ? "Mono" : s.kind === "serif" ? "Serif" : "Sans";
  const v = s.bold && s.italic ? "BoldItalic" : s.bold ? "Bold" : s.italic ? "Italic" : "Regular";
  return `Liberation${fam}-${v}.ttf`;
}

export type Analysis = {
  /** characters the original font writes, with their code and the glyph in the embedded program (if any) */
  chars: Map<string, { code: Code; gid?: number }>;
  /** a font file for the browser, when the program could be read */
  web?: Uint8Array;
  style: FontStyle;
  embedded: boolean;
  std?: string;
};

type CodeGid = { code: Code; gid: number; width: number; ch: string };

function simpleCode(c: number): Code { return { code: c, len: 1, bytes: Uint8Array.of(c) }; }

/** The encoding of a simple font as the PDF gives it: base encoding name and differences. */
function pdfEncoding(ctx: PDFContext, dict: PDFDict): { base?: string[]; diffs: Map<number, string> } {
  const enc = get(ctx, dict, "Encoding");
  const diffs = new Map<number, string>();
  const nm = nameOf(enc) ?? (enc instanceof PDFDict ? getName(ctx, enc, "BaseEncoding") : undefined);
  const base = nm === "WinAnsiEncoding" ? WIN_ANSI : nm === "MacRomanEncoding" ? MAC_ROMAN : nm === "StandardEncoding" ? STANDARD : undefined;
  if (enc instanceof PDFDict) {
    let code = 0;
    for (const x of getArray(ctx, enc, "Differences")?.asArray() ?? []) {
      const v = resolve(ctx, x);
      if (v instanceof PDFNumber) code = v.asNumber();
      else if (v instanceof PDFName) diffs.set(code++, v.decodeText());
    }
  }
  return { base, diffs };
}

/** Code → glyph for every code the font uses, by the rules of ISO 32000 §9.6.5 and §9.7.4. */
function glyphMap(ctx: PDFContext, f: FontInfo, p: Program, tables: Tables | null): CodeGid[] {
  const out: CodeGid[] = [];
  const uniOf = (c: Code) => f.unicode(c);
  if (f.composite) {
    const inv = f.inverse();
    let cidToGid: (cid: number) => number = (c) => c;
    if (p.kind === "truetype" || (p.kind === "opentype" && tables?.has("glyf"))) {
      const m = get(ctx, f.cidFont, "CIDToGIDMap");
      if (m instanceof PDFStream) {
        const b = streamBytes(m);
        if (b) cidToGid = (c) => (2 * c + 1 < b.length ? (b[2 * c] << 8) | b[2 * c + 1] : 0);
      }
    } else {
      const cff = p.kind === "cff" ? readCff(p.data) : tables?.get("CFF ") ? readCff(tables.get("CFF ")!) : null;
      if (cff?.cidKeyed) {
        const byCid = new Map<number, number>();
        cff.cids.forEach((cid, g) => byCid.set(cid, g));
        cidToGid = (c) => byCid.get(c) ?? 0;
      }
    }
    for (const [ch, code] of inv) out.push({ code, gid: cidToGid(f.cid(code)), width: f.width(code), ch });
    return out;
  }

  const { base, diffs } = pdfEncoding(ctx, f.dict);
  const nameAt = (c: number) => diffs.get(c) ?? base?.[c] ?? "";
  if (p.kind === "truetype" || (p.kind === "opentype" && tables?.has("glyf"))) {
    const cm = readCmap(tables?.get("cmap"));
    const c30 = cm.get("3,0"), c31 = cm.get("3,1"), c10 = cm.get("1,0");
    const symbolic = (getNum(ctx, f.descriptor, "Flags", 0) & 4) !== 0;
    for (let c = 0; c < 256; c++) {
      let gid = 0;
      const nm = nameAt(c) || (symbolic ? "" : STANDARD[c]);
      if (c31 && nm && !(symbolic && !diffs.has(c) && !base)) {
        const u = glyphUnicode(nm);
        if (u !== undefined) gid = c31.get(u) ?? 0;
      }
      if (!gid && c30) gid = c30.get(c) ?? c30.get(0xf000 + c) ?? c30.get(0xf100 + c) ?? c30.get(0xf200 + c) ?? 0;
      if (!gid && c10) {
        const mac = nm ? MAC_ROMAN.indexOf(nm) : -1;
        gid = c10.get(mac >= 0 ? mac : c) ?? 0;
      }
      if (!gid && !cm.size) gid = c;
      const code = simpleCode(c);
      const u = uniOf(code);
      if (gid && u) out.push({ code, gid, width: f.width(code), ch: u });
    }
    return out;
  }
  const cff = p.kind === "cff" ? readCff(p.data) : tables?.get("CFF ") ? readCff(tables.get("CFF ")!) : null;
  if (!cff) return out;
  const byName = new Map<string, number>();
  cff.names.forEach((n, g) => { if (!byName.has(n)) byName.set(n, g); });
  for (let c = 0; c < 256; c++) {
    const nm = nameAt(c);
    let gid = nm ? byName.get(nm) ?? 0 : 0;
    if (!gid && !diffs.has(c) && !base) gid = cff.encoding.get(c) ?? 0;
    if (!gid && !nm) { const sn = STANDARD[c]; gid = sn ? byName.get(sn) ?? 0 : 0; }
    const code = simpleCode(c);
    const u = uniOf(code) ?? (gid && cff.names[gid] ? (() => { const cp = glyphUnicode(cff.names[gid]); return cp === undefined ? undefined : String.fromCodePoint(cp); })() : undefined);
    if (gid && u) out.push({ code, gid, width: f.width(code), ch: u });
  }
  return out;
}

/** What the original font can write, and a browser font made from it. */
export function analyse(ctx: PDFContext, f: FontInfo, family: string): Analysis {
  const style = styleOf(ctx, f);
  const p = f.subtype === "Type3" ? undefined : program(ctx, f);
  const chars = new Map<string, { code: Code; gid?: number }>();
  if (!p) {
    // not embedded: the viewer draws it with a font of its own, which has every letter of the encoding
    for (const [ch, code] of f.inverse()) if (ch.length && ch.trim() !== "" || ch === " ") chars.set(ch, { code });
    return { chars, style, embedded: false, std: f.std };
  }
  if (p.kind === "type1") {
    for (const [ch, code] of f.inverse()) chars.set(ch, { code });
    return { chars, style, embedded: true };
  }
  const tables = p.kind === "cff" ? null : readSfnt(p.data);
  const map = glyphMap(ctx, f, p, tables);
  for (const m of map) if (!chars.has(m.ch)) chars.set(m.ch, { code: m.code, gid: m.gid });
  let web: Uint8Array | undefined;
  try { web = buildWeb(f, p, tables, map, style, family); } catch { web = undefined; }
  return { chars, web, style, embedded: true };
}

function buildWeb(f: FontInfo, p: Program, tables: Tables | null, map: CodeGid[], style: FontStyle, family: string): Uint8Array | undefined {
  const cffData = p.kind === "cff" ? p.data : tables?.get("CFF ");
  const isCff = Boolean(cffData) && !tables?.has("glyf");
  let upm: number, glyphs: number, bbox: number[];
  const out: Tables = new Map();
  if (isCff) {
    const cff = readCff(cffData!);
    if (!cff) return undefined;
    upm = Math.round(1 / (cff.matrix[0] || 0.001));
    glyphs = cff.glyphs;
    bbox = cff.bbox.map(Math.round);
    out.set("CFF ", cffData!);
    out.set("maxp", buildMaxp05(glyphs));
  } else {
    const head = tables?.get("head"), loca = tables?.get("loca"), glyf = tables?.get("glyf");
    if (!head || !loca || !glyf || head.length < 54) return undefined;
    upm = u16(head, 18) || 1000;
    bbox = [i16(head, 36), i16(head, 38), i16(head, 40), i16(head, 42)];
    const longLoca = i16(head, 50) === 1;
    const fromLoca = loca.length / (longLoca ? 4 : 2) - 1;
    const maxp = tables!.get("maxp");
    glyphs = maxp && maxp.length >= 6 ? Math.min(u16(maxp, 4), fromLoca) : fromLoca;
    if (!(glyphs > 0)) return undefined;
    for (const t of ["glyf", "loca", "head", "cvt ", "fpgm", "prep", "gasp"]) { const v = tables!.get(t); if (v) out.set(t, v); }
    if (maxp && maxp.length >= 32) {
      const m = maxp.slice(0, 32);
      m[4] = glyphs >> 8; m[5] = glyphs & 255;
      out.set("maxp", m);
    } else {
      const m = new Uint8Array(32);
      m.set([0, 1, 0, 0, glyphs >> 8, glyphs & 255]);
      for (let o = 6; o < 32; o += 2) { m[o] = 0x7f; m[o + 1] = 0xff; }
      m[14] = 0; m[15] = 2; // maxZones
      out.set("maxp", m);
    }
  }
  // advances: the PDF's widths for every glyph it uses, the program's own for the rest
  const adv: number[] = new Array(glyphs).fill(0);
  const lsb: number[] = new Array(glyphs).fill(0);
  const hhea = tables?.get("hhea"), hmtx = tables?.get("hmtx");
  if (hhea && hmtx && hhea.length >= 36) {
    const nh = u16(hhea, 34);
    for (let g = 0; g < glyphs; g++) {
      const k = Math.min(g, nh - 1);
      if (4 * k + 2 <= hmtx.length) adv[g] = u16(hmtx, 4 * k);
      const lo = g < nh ? 4 * g + 2 : 4 * nh + 2 * (g - nh);
      if (lo + 2 <= hmtx.length) lsb[g] = i16(hmtx, lo);
    }
  }
  const cmap = new Map<number, number>();
  for (const m of map) {
    if (m.gid <= 0 || m.gid >= glyphs) continue;
    adv[m.gid] = Math.round(m.width * upm);
    for (const ch of m.ch.length === 1 || [...m.ch].length === 1 ? [m.ch] : []) {
      const cp = ch.codePointAt(0)!;
      if (!cmap.has(cp)) cmap.set(cp, m.gid);
    }
  }
  if (!cmap.size) return undefined;
  const metrics: Metrics = {
    upm, ascent: Math.round(FONT_ASCENT * upm), descent: Math.round(FONT_DESCENT * upm), bbox,
    bold: style.bold, italic: style.italic, italicAngle: 0, fixed: style.kind === "mono", weight: style.bold ? 700 : 400, family,
  };
  const cps = [...cmap.keys()];
  out.set("cmap", buildCmap(cmap));
  out.set("hhea", buildHhea(metrics, adv));
  out.set("hmtx", buildHmtx(adv, lsb));
  out.set("OS/2", buildOS2(metrics, adv, Math.min(...cps), Math.max(...cps)));
  out.set("name", buildName(family));
  out.set("post", buildPost(metrics));
  if (isCff) out.set("head", buildHead(metrics));
  else {
    // the program's head, with the line metrics of ours left alone (they live in hhea and OS/2)
    const h = out.get("head")!.slice();
    out.set("head", h);
  }
  void f;
  return writeSfnt(out, isCff);
}

/** For a standard-14 font: whether its metrics (and so every viewer's stand-in font) have a glyph for `ch`. */
export function stdGlyph(stdName: string, ch: string): { name: string; width: number } | undefined {
  const cp = ch.codePointAt(0)!;
  const names = glyphNamesFor(cp);
  const font = std(stdName);
  for (const n of names) {
    const w = font.getWidthOfGlyph(n);
    if (typeof w === "number") return { name: n, width: w };
  }
  return undefined;
}

import { UNICODE_TO_GLYPH } from "./agl";
function glyphNamesFor(cp: number): string[] {
  const out: string[] = [];
  const n = UNICODE_TO_GLYPH.get(cp);
  if (n) out.push(n);
  // older names for the Romanian comma-below letters, used by the Adobe core fonts
  if (cp === 0x0219) out.push("scommaaccent");
  if (cp === 0x0218) out.push("Scommaaccent");
  return out;
}

export { getDict };
