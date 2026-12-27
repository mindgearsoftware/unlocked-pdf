/**
 * Content streams as a list of operators, and back to bytes. Numbers keep their written form, so a stream that is
 * read and written again without changes says the same thing. Inline images (BI … ID … EI) are kept as one operator
 * with their dictionary and data.
 */

export type Tok =
  | { k: "num"; v: number; s: string }
  | { k: "name"; v: string; s: string }
  | { k: "str"; b: Uint8Array; hex: boolean }
  | { k: "arr"; v: Tok[] }
  | { k: "dict"; v: Map<string, Tok> }
  | { k: "bool"; v: boolean }
  | { k: "null" };

export type Op = { op: string; args: Tok[]; image?: { dict: Map<string, Tok>; data: Uint8Array } };

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);
const isReg = (c: number) => !WS.has(c) && !DELIM.has(c);

export const num = (v: number): Tok => ({ k: "num", v, s: fmt(v) });
export const nameTok = (v: string): Tok => ({ k: "name", v, s: encodeName(v) });
export const str = (b: Uint8Array): Tok => ({ k: "str", b, hex: false });

export function fmt(n: number): string {
  if (!isFinite(n)) return "0";
  const r = Math.round(n * 10000) / 10000;
  if (Object.is(r, -0)) return "0";
  return String(r);
}

function encodeName(v: string): string {
  let s = "";
  for (const ch of new TextEncoder().encode(v)) {
    s += ch < 0x21 || ch > 0x7e || ch === 0x23 || DELIM.has(ch) ? "#" + ch.toString(16).padStart(2, "0") : String.fromCharCode(ch);
  }
  return s;
}

function decodeName(raw: string): string {
  if (!raw.includes("#")) return raw;
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "#" && /^[0-9a-fA-F]{2}$/.test(raw.slice(i + 1, i + 3))) { bytes.push(parseInt(raw.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(raw.charCodeAt(i) & 255);
  }
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes)); } catch { return String.fromCharCode(...bytes); }
}

export class Lexer {
  pos = 0;
  constructor(readonly b: Uint8Array) {}

  private skip() {
    const b = this.b;
    while (this.pos < b.length) {
      const c = b[this.pos];
      if (WS.has(c)) this.pos++;
      else if (c === 0x25) { while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++; }
      else break;
    }
  }

  /** The next token, or an operator keyword as { op }, or null at the end. */
  next(): Tok | { op: string } | null {
    this.skip();
    const b = this.b;
    if (this.pos >= b.length) return null;
    const c = b[this.pos];
    if (c === 0x2f) { // name
      const start = ++this.pos;
      while (this.pos < b.length && isReg(b[this.pos])) this.pos++;
      const raw = latin1(b, start, this.pos);
      return { k: "name", v: decodeName(raw), s: raw };
    }
    if (c === 0x28) return this.literal();
    if (c === 0x3c) {
      if (b[this.pos + 1] === 0x3c) { this.pos += 2; return this.dict(); }
      return this.hexString();
    }
    if (c === 0x5b) {
      this.pos++;
      const v: Tok[] = [];
      for (;;) {
        this.skip();
        if (this.pos >= b.length) break;
        if (b[this.pos] === 0x5d) { this.pos++; break; }
        const t = this.next();
        if (!t) break;
        if ("op" in t) { if (t.op === "true" || t.op === "false" || t.op === "null") continue; else continue; }
        v.push(t);
      }
      return { k: "arr", v };
    }
    if (c === 0x5d || c === 0x7b || c === 0x7d || c === 0x29 || c === 0x3e) { this.pos++; return this.next(); }
    // number or keyword
    const start = this.pos;
    while (this.pos < b.length && isReg(b[this.pos])) this.pos++;
    if (this.pos === start) { this.pos++; return this.next(); }
    const s = latin1(b, start, this.pos);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return { k: "num", v: parseFloat(s), s: s.replace(/^\+/, "") };
    if (/^[+-]?[\d.]+$/.test(s)) { const v = parseFloat(s.replace(/(\..*)\./g, "$1")) || 0; return { k: "num", v, s: fmt(v) }; }
    if (s === "true") return { k: "bool", v: true };
    if (s === "false") return { k: "bool", v: false };
    if (s === "null") return { k: "null" };
    return { op: s };
  }

  private dict(): Tok {
    const v = new Map<string, Tok>();
    for (;;) {
      this.skip();
      if (this.pos >= this.b.length) break;
      if (this.b[this.pos] === 0x3e && this.b[this.pos + 1] === 0x3e) { this.pos += 2; break; }
      const k = this.next();
      if (!k) break;
      if ("op" in k || k.k !== "name") continue;
      const val = this.next();
      if (!val || "op" in val) { if (val && "op" in val) v.set(k.v, { k: "null" }); continue; }
      v.set(k.v, val);
    }
    return { k: "dict", v };
  }

  private literal(): Tok {
    const b = this.b;
    this.pos++;
    const out: number[] = [];
    let depth = 1;
    while (this.pos < b.length) {
      const c = b[this.pos++];
      if (c === 0x5c) {
        const e = b[this.pos++];
        switch (e) {
          case 0x6e: out.push(10); break;
          case 0x72: out.push(13); break;
          case 0x74: out.push(9); break;
          case 0x62: out.push(8); break;
          case 0x66: out.push(12); break;
          case 0x0d: if (b[this.pos] === 0x0a) this.pos++; break;
          case 0x0a: break;
          default:
            if (e >= 0x30 && e <= 0x37) {
              let v = e - 0x30;
              for (let i = 0; i < 2 && b[this.pos] >= 0x30 && b[this.pos] <= 0x37; i++) v = v * 8 + (b[this.pos++] - 0x30);
              out.push(v & 255);
            } else if (e !== undefined) out.push(e);
        }
      } else if (c === 0x28) { depth++; out.push(c); }
      else if (c === 0x29) { if (--depth === 0) break; out.push(c); }
      else out.push(c);
    }
    return { k: "str", b: Uint8Array.from(out), hex: false };
  }

  private hexString(): Tok {
    const b = this.b;
    this.pos++;
    const out: number[] = [];
    let hi = -1;
    while (this.pos < b.length) {
      const c = b[this.pos++];
      if (c === 0x3e) break;
      const v = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 55 : c >= 0x61 && c <= 0x66 ? c - 87 : -1;
      if (v < 0) continue;
      if (hi < 0) hi = v; else { out.push(hi * 16 + v); hi = -1; }
    }
    if (hi >= 0) out.push(hi * 16);
    return { k: "str", b: Uint8Array.from(out), hex: true };
  }

  /** After "ID": the inline image data up to its "EI". */
  inlineData(dict: Map<string, Tok>): Uint8Array {
    const b = this.b;
    // one white-space byte after ID
    if (WS.has(b[this.pos])) this.pos++;
    const start = this.pos;
    const exact = inlineLength(dict);
    if (exact !== null && start + exact <= b.length) {
      let e = start + exact;
      while (e < b.length && WS.has(b[e])) e++;
      if (b[e] === 0x45 && b[e + 1] === 0x49 && (e + 2 >= b.length || !isReg(b[e + 2]))) {
        this.pos = e + 2;
        return b.subarray(start, start + exact);
      }
    }
    for (let i = start; i + 1 < b.length; i++) {
      if (b[i] === 0x45 && b[i + 1] === 0x49 && (i === start || WS.has(b[i - 1])) && (i + 2 >= b.length || WS.has(b[i + 2]))) {
        if (plausibleAfter(b, i + 2)) {
          this.pos = i + 2;
          let end = i;
          if (end > start && WS.has(b[end - 1])) end--;
          return b.subarray(start, end);
        }
      }
    }
    this.pos = b.length;
    return b.subarray(start);
  }
}

/** The byte length of an unfiltered inline image, when it can be known. */
function inlineLength(d: Map<string, Tok>): number | null {
  const g = (a: string, b: string) => d.get(a) ?? d.get(b);
  const f = g("F", "Filter");
  if (f && !(f.k === "arr" && f.v.length === 0)) return null;
  const w = g("W", "Width"), h = g("H", "Height");
  if (w?.k !== "num" || h?.k !== "num") return null;
  const im = g("IM", "ImageMask");
  const isMask = im?.k === "bool" && im.v;
  const bpcT = g("BPC", "BitsPerComponent");
  const bpc = isMask ? 1 : bpcT?.k === "num" ? bpcT.v : 8;
  const cs = g("CS", "ColorSpace");
  let n = 1;
  if (!isMask && cs) {
    const nm = cs.k === "name" ? cs.v : cs.k === "arr" && cs.v[0]?.k === "name" ? cs.v[0].v : "";
    if (nm === "RGB" || nm === "DeviceRGB" || nm === "CalRGB" || nm === "Lab") n = 3;
    else if (nm === "CMYK" || nm === "DeviceCMYK") n = 4;
    else if (nm === "I" || nm === "Indexed" || nm === "G" || nm === "DeviceGray" || nm === "CalGray") n = 1;
    else return null;
  }
  return Math.ceil((w.v * n * bpc) / 8) * h.v;
}

/** Whether what follows a candidate "EI" looks like content-stream syntax (and not more binary image data). */
function plausibleAfter(b: Uint8Array, at: number): boolean {
  const end = Math.min(b.length, at + 48);
  for (let i = at; i < end; i++) {
    const c = b[i];
    if (c > 0x7e || (c < 0x20 && !WS.has(c))) return false;
  }
  return true;
}

function latin1(b: Uint8Array, s: number, e: number): string {
  let out = "";
  for (let i = s; i < e; i++) out += String.fromCharCode(b[i]);
  return out;
}

/** Parses a whole content stream. */
export function parseOps(b: Uint8Array): Op[] {
  const lx = new Lexer(b);
  const ops: Op[] = [];
  let args: Tok[] = [];
  for (;;) {
    const t = lx.next();
    if (!t) break;
    if (!("op" in t)) { args.push(t); continue; }
    if (t.op === "BI") {
      const dict = new Map<string, Tok>();
      for (;;) {
        const k = lx.next();
        if (!k || ("op" in k)) {
          if (k && "op" in k && k.op === "ID") break;
          if (!k) break;
          continue;
        }
        if (k.k !== "name") continue;
        const v = lx.next();
        if (!v) break;
        if ("op" in v) { if (v.op === "ID") break; continue; }
        dict.set(k.v, v);
      }
      const data = lx.inlineData(dict);
      ops.push({ op: "BI", args: [], image: { dict, data } });
      args = [];
      continue;
    }
    ops.push({ op: t.op, args });
    args = [];
  }
  return ops;
}

// -------------------------------------------------------------------------------------------- writing

function strBytes(b: Uint8Array, out: number[]) {
  out.push(0x28);
  for (const c of b) {
    if (c === 0x28 || c === 0x29 || c === 0x5c) out.push(0x5c, c);
    else if (c === 10) out.push(0x5c, 0x6e);
    else if (c === 13) out.push(0x5c, 0x72);
    else if (c < 0x20 || c > 0x7e) { const o = c.toString(8).padStart(3, "0"); out.push(0x5c, o.charCodeAt(0), o.charCodeAt(1), o.charCodeAt(2)); }
    else out.push(c);
  }
  out.push(0x29);
}

const ascii = (s: string, out: number[]) => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255); };

function writeTok(t: Tok, out: number[]) {
  switch (t.k) {
    case "num": ascii(t.s, out); break;
    case "name": out.push(0x2f); ascii(t.s, out); break;
    case "str":
      if (t.hex) { out.push(0x3c); for (const c of t.b) ascii(c.toString(16).padStart(2, "0"), out); out.push(0x3e); }
      else strBytes(t.b, out);
      break;
    case "arr":
      out.push(0x5b);
      t.v.forEach((x, i) => { if (i) out.push(32); writeTok(x, out); });
      out.push(0x5d);
      break;
    case "dict":
      ascii("<<", out);
      for (const [k, v] of t.v) { out.push(0x2f); ascii(encodeName(k), out); out.push(32); writeTok(v, out); out.push(32); }
      ascii(">>", out);
      break;
    case "bool": ascii(t.v ? "true" : "false", out); break;
    case "null": ascii("null", out); break;
  }
}

/** Writes operators back to a content stream. */
export function writeOps(ops: Op[]): Uint8Array {
  const out: number[] = [];
  const chunks: Uint8Array[] = [];
  const flush = () => { if (out.length) { chunks.push(Uint8Array.from(out)); out.length = 0; } };
  for (const o of ops) {
    if (o.op === "BI" && o.image) {
      ascii("BI", out);
      for (const [k, v] of o.image.dict) { out.push(32, 0x2f); ascii(encodeName(k), out); out.push(32); writeTok(v, out); }
      ascii(" ID ", out);
      flush();
      chunks.push(o.image.data);
      ascii("\nEI\n", out);
      continue;
    }
    for (const a of o.args) { writeTok(a, out); out.push(32); }
    ascii(o.op, out);
    out.push(10);
    if (out.length > 65536) flush();
  }
  flush();
  let n = 0;
  for (const c of chunks) n += c.length;
  const res = new Uint8Array(n);
  let p = 0;
  for (const c of chunks) { res.set(c, p); p += c.length; }
  return res;
}
