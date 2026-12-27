/**
 * Just enough of the OpenType format to turn a font program taken out of a PDF into a font a browser accepts:
 * reading tables and character maps, reading the charset and encoding of a bare CFF font, and writing a font file
 * back with a new Unicode character map and the metrics tables browsers require.
 */
import { CFF_STD } from "./cffstd";
import { STANDARD } from "./encodings";

export type Tables = Map<string, Uint8Array>;

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const i16 = (b: Uint8Array, o: number) => { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; };
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];

export function readSfnt(b: Uint8Array): Tables | null {
  if (b.length < 12) return null;
  const tag = u32(b, 0);
  if (tag !== 0x00010000 && tag !== 0x74727565 && tag !== 0x4f54544f) return null; // 1.0, 'true', 'OTTO'
  const n = u16(b, 4);
  const out: Tables = new Map();
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    if (r + 16 > b.length) return null;
    const t = String.fromCharCode(b[r], b[r + 1], b[r + 2], b[r + 3]);
    const off = u32(b, r + 8), len = u32(b, r + 12);
    if (off + len > b.length) continue;
    out.set(t, b.subarray(off, off + len));
  }
  return out;
}

/** The subtables of a 'cmap' table: (platform, encoding) → code → glyph. */
export function readCmap(t: Uint8Array | undefined): Map<string, Map<number, number>> {
  const out = new Map<string, Map<number, number>>();
  if (!t || t.length < 4) return out;
  const n = u16(t, 2);
  for (let i = 0; i < n; i++) {
    const r = 4 + i * 8;
    if (r + 8 > t.length) break;
    const key = `${u16(t, r)},${u16(t, r + 2)}`;
    const off = u32(t, r + 4);
    if (off + 4 > t.length || out.has(key)) continue;
    const m = new Map<number, number>();
    try {
      const fmt = u16(t, off);
      if (fmt === 0) {
        for (let c = 0; c < 256; c++) m.set(c, t[off + 6 + c]);
      } else if (fmt === 4) {
        const segX2 = u16(t, off + 6), seg = segX2 / 2;
        const ends = off + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
        for (let s = 0; s < seg; s++) {
          const end = u16(t, ends + 2 * s), start = u16(t, starts + 2 * s), delta = i16(t, deltas + 2 * s), ro = u16(t, ranges + 2 * s);
          for (let c = start; c <= end && c !== 0xffff; c++) {
            let g: number;
            if (ro === 0) g = (c + delta) & 0xffff;
            else {
              const at = ranges + 2 * s + ro + 2 * (c - start);
              if (at + 2 > t.length) break;
              g = u16(t, at);
              if (g) g = (g + delta) & 0xffff;
            }
            if (g) m.set(c, g);
          }
        }
      } else if (fmt === 6) {
        const first = u16(t, off + 6), cnt = u16(t, off + 8);
        for (let k = 0; k < cnt; k++) { const g = u16(t, off + 10 + 2 * k); if (g) m.set(first + k, g); }
      } else if (fmt === 12) {
        const groups = u32(t, off + 12);
        for (let k = 0; k < groups && off + 16 + 12 * k + 12 <= t.length; k++) {
          const g0 = off + 16 + 12 * k;
          const sc = u32(t, g0), ec = Math.min(u32(t, g0 + 4), sc + 0xffff), sg = u32(t, g0 + 8);
          for (let c = sc; c <= ec; c++) m.set(c, sg + c - sc);
        }
      }
    } catch { /* a broken subtable is skipped */ }
    out.set(key, m);
  }
  return out;
}

// ----------------------------------------------------------------------------------------------------- CFF

export type Cff = {
  glyphs: number;
  /** per glyph: its name (name-keyed fonts) */
  names: string[];
  /** per glyph: its CID (CID-keyed fonts) */
  cids: number[];
  cidKeyed: boolean;
  /** the font's own encoding, code → glyph (name-keyed fonts) */
  encoding: Map<number, number>;
  matrix: number[];
  bbox: number[];
  italicAngle: number;
  fixed: boolean;
};

type Index = { count: number; items: Uint8Array[]; end: number };

function readIndex(b: Uint8Array, o: number): Index {
  const count = u16(b, o);
  if (count === 0) return { count, items: [], end: o + 2 };
  const os = b[o + 2];
  const offAt = (i: number) => { let v = 0; for (let k = 0; k < os; k++) v = v * 256 + b[o + 3 + i * os + k]; return v; };
  const base = o + 3 + (count + 1) * os - 1;
  const items: Uint8Array[] = [];
  for (let i = 0; i < count; i++) items.push(b.subarray(base + offAt(i), base + offAt(i + 1)));
  return { count, items, end: base + offAt(count) };
}

function readDict(d: Uint8Array): Map<number, number[]> {
  const out = new Map<number, number[]>();
  let ops: number[] = [];
  for (let i = 0; i < d.length;) {
    const b0 = d[i];
    if (b0 <= 21) {
      let key = b0;
      i++;
      if (b0 === 12) { key = 1200 + d[i]; i++; }
      out.set(key, ops);
      ops = [];
    } else if (b0 === 28) { ops.push(i16(d, i + 1)); i += 3; }
    else if (b0 === 29) { ops.push((u32(d, i + 1) | 0)); i += 5; }
    else if (b0 === 30) {
      let s = "";
      i++;
      const nib = "0123456789.EE?-?";
      for (;;) {
        const v = d[i++];
        const a = v >> 4, c = v & 15;
        if (a === 15) break;
        s += a === 12 ? "E-" : nib[a];
        if (c === 15) break;
        s += c === 12 ? "E-" : nib[c];
      }
      ops.push(parseFloat(s));
    } else if (b0 >= 32 && b0 <= 246) { ops.push(b0 - 139); i++; }
    else if (b0 >= 247 && b0 <= 250) { ops.push((b0 - 247) * 256 + d[i + 1] + 108); i += 2; }
    else if (b0 >= 251 && b0 <= 254) { ops.push(-(b0 - 251) * 256 - d[i + 1] - 108); i += 2; }
    else i++;
  }
  return out;
}

/** The standard encoding as CFF predefines it: code → SID. */
const STD_ENCODING_CODES: number[] = STANDARD.map((n) => (n ? CFF_STD.indexOf(n) : 0)).map((v) => (v > 0 ? v : 0));

export function readCff(b: Uint8Array): Cff | null {
  try {
    if (b.length < 4 || b[0] !== 1) return null;
    const hdr = b[2];
    const names = readIndex(b, hdr);
    const top = readIndex(b, names.end);
    const strings = readIndex(b, top.end);
    if (!top.items.length) return null;
    const dict = readDict(top.items[0]);
    const sid = (s: number) => (s < 391 ? CFF_STD[s] : new TextDecoder("latin1").decode(strings.items[s - 391] ?? new Uint8Array(0)));
    const csOff = dict.get(17)?.[0];
    if (csOff === undefined) return null;
    const glyphs = u16(b, csOff);
    const cidKeyed = dict.has(1230);
    const charsetOff = dict.get(15)?.[0] ?? 0;
    const ids: number[] = [0];
    if (charsetOff > 2) {
      const fmt = b[charsetOff];
      let o = charsetOff + 1;
      if (fmt === 0) for (let g = 1; g < glyphs; g++, o += 2) ids.push(u16(b, o));
      else {
        while (ids.length < glyphs && o < b.length) {
          const first = u16(b, o);
          const left = fmt === 1 ? b[o + 2] : u16(b, o + 2);
          o += fmt === 1 ? 3 : 4;
          for (let k = 0; k <= left && ids.length < glyphs; k++) ids.push(first + k);
        }
      }
    } else {
      // predefined charsets: ISOAdobe (0) lists SIDs 1..228 in order; the expert sets are rare in PDFs
      for (let g = 1; g < glyphs; g++) ids.push(g);
    }
    const encoding = new Map<number, number>();
    if (!cidKeyed) {
      const encOff = dict.get(16)?.[0] ?? 0;
      const gidOfSid = new Map<number, number>();
      ids.forEach((s, g) => gidOfSid.set(s, g));
      if (encOff === 0) {
        STD_ENCODING_CODES.forEach((s, c) => { const g = gidOfSid.get(s); if (s && g) encoding.set(c, g); });
      } else if (encOff > 1) {
        const fmt = b[encOff] & 0x7f, sup = b[encOff] & 0x80;
        let o = encOff + 1;
        if (fmt === 0) {
          const n = b[o++];
          for (let g = 1; g <= n; g++) encoding.set(b[o++], g);
        } else if (fmt === 1) {
          const n = b[o++];
          let g = 1;
          for (let r = 0; r < n; r++) {
            const first = b[o], left = b[o + 1];
            o += 2;
            for (let k = 0; k <= left; k++) encoding.set(first + k, g++);
          }
        }
        if (sup) {
          const n = b[o++];
          for (let k = 0; k < n; k++, o += 3) { const g = gidOfSid.get(u16(b, o + 1)); if (g) encoding.set(b[o], g); }
        }
      }
    }
    return {
      glyphs,
      names: cidKeyed ? [] : ids.map(sid),
      cids: cidKeyed ? ids : [],
      cidKeyed,
      encoding,
      matrix: dict.get(1207) ?? [0.001, 0, 0, 0.001, 0, 0],
      bbox: dict.get(5) ?? [0, 0, 0, 0],
      italicAngle: dict.get(1202)?.[0] ?? 0,
      fixed: (dict.get(1201)?.[0] ?? 0) !== 0,
    };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------------------------- writing

class W {
  private parts: number[] = [];
  u8(v: number) { this.parts.push(v & 255); return this; }
  u16(v: number) { return this.u8(v >> 8).u8(v); }
  i16(v: number) { return this.u16(v < 0 ? v + 0x10000 : v); }
  u32(v: number) { return this.u16(Math.floor(v / 65536) & 0xffff).u16(v & 0xffff); }
  bytes(b: ArrayLike<number>) { for (let i = 0; i < b.length; i++) this.parts.push(b[i] & 255); return this; }
  get length() { return this.parts.length; }
  done() { return Uint8Array.from(this.parts); }
}

/** A Unicode 'cmap' (format 4 for the basic plane, format 12 for everything). */
export function buildCmap(map: Map<number, number>): Uint8Array {
  const pairs = [...map].filter(([, g]) => g > 0).sort((a, b) => a[0] - b[0]);
  const bmp = pairs.filter(([c]) => c < 0xffff);
  // format 4: runs of consecutive codes with consecutive glyphs share a segment
  const segs: { start: number; end: number; delta: number }[] = [];
  for (const [c, g] of bmp) {
    const last = segs[segs.length - 1];
    if (last && c === last.end + 1 && ((g - c) & 0xffff) === last.delta) last.end = c;
    else segs.push({ start: c, end: c, delta: (g - c) & 0xffff });
  }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const n = segs.length;
  let sr = 1, es = 0;
  while (sr * 2 <= n) { sr *= 2; es++; }
  const f4 = new W();
  f4.u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(sr * 2).u16(es).u16(2 * n - sr * 2);
  for (const s of segs) f4.u16(s.end);
  f4.u16(0);
  for (const s of segs) f4.u16(s.start);
  for (const s of segs) f4.u16(s.delta);
  for (let i = 0; i < n; i++) f4.u16(0);
  const groups: { s: number; e: number; g: number }[] = [];
  for (const [c, g] of pairs) {
    const last = groups[groups.length - 1];
    if (last && c === last.e + 1 && g === last.g + (c - last.s)) last.e = c;
    else groups.push({ s: c, e: c, g });
  }
  const f12 = new W();
  f12.u16(12).u16(0).u32(16 + groups.length * 12).u32(0).u32(groups.length);
  for (const gr of groups) f12.u32(gr.s).u32(gr.e).u32(gr.g);
  const a = f4.done(), b = f12.done();
  const out = new W();
  out.u16(0).u16(2);
  out.u16(3).u16(1).u32(4 + 16);
  out.u16(3).u16(10).u32(4 + 16 + a.length);
  out.bytes(a).bytes(b);
  return out.done();
}

export type Metrics = {
  upm: number;
  ascent: number;
  descent: number;
  bbox: number[];
  bold: boolean;
  italic: boolean;
  italicAngle: number;
  fixed: boolean;
  weight: number;
  family: string;
};

export function buildHhea(m: Metrics, advances: number[]): Uint8Array {
  const w = new W();
  w.u32(0x00010000).i16(m.ascent).i16(-m.descent).i16(0).u16(Math.max(0, ...advances)).i16(Math.min(0, m.bbox[0]))
    .i16(0).i16(m.bbox[2]).i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(advances.length);
  return w.done();
}

export function buildHmtx(advances: number[], lsb: number[]): Uint8Array {
  const w = new W();
  advances.forEach((a, i) => w.u16(Math.max(0, Math.round(a))).i16(lsb[i] ?? 0));
  return w.done();
}

export function buildOS2(m: Metrics, advances: number[], first: number, last: number): Uint8Array {
  const used = advances.filter((a) => a > 0);
  const avg = used.length ? Math.round(used.reduce((a, b) => a + b, 0) / used.length) : 0;
  const w = new W();
  w.u16(4).i16(avg).u16(m.weight).u16(5).u16(0);
  for (let i = 0; i < 10; i++) w.i16(0);
  w.i16(0);
  for (let i = 0; i < 10; i++) w.u8(0);
  for (let i = 0; i < 4; i++) w.u32(0);
  w.bytes([0x46, 0x4f, 0x41, 0x49]); // 'FOAI'
  w.u16((m.italic ? 1 : 0) | (m.bold ? 32 : 0) | (!m.italic && !m.bold ? 64 : 0) | 128);
  w.u16(Math.min(first, 0xffff)).u16(Math.min(last, 0xffff));
  w.i16(m.ascent).i16(-m.descent).i16(0).u16(m.ascent).u16(m.descent);
  w.u32(1).u32(0);
  w.i16(0).i16(0).u16(0).u16(32).u16(1);
  return w.done();
}

export function buildName(family: string): Uint8Array {
  const recs: [number, string][] = [[1, family], [2, "Regular"], [3, family], [4, family], [6, family.replace(/[^A-Za-z0-9-]/g, "")]];
  const strs = recs.map(([, s]) => { const w = new W(); for (const ch of s) w.u16(ch.charCodeAt(0)); return w.done(); });
  const w = new W();
  w.u16(0).u16(recs.length).u16(6 + recs.length * 12);
  let off = 0;
  recs.forEach(([id], i) => { w.u16(3).u16(1).u16(0x409).u16(id).u16(strs[i].length).u16(off); off += strs[i].length; });
  for (const s of strs) w.bytes(s);
  return w.done();
}

export function buildPost(m: Metrics): Uint8Array {
  const w = new W();
  const ang = Math.round(m.italicAngle * 65536);
  w.u32(0x00030000).u32(ang < 0 ? ang + 0x100000000 : ang).i16(-Math.round(m.upm * 0.1)).i16(Math.round(m.upm * 0.05)).u32(m.fixed ? 1 : 0).u32(0).u32(0).u32(0).u32(0);
  return w.done();
}

export function buildHead(m: Metrics): Uint8Array {
  const w = new W();
  w.u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(3).u16(m.upm);
  w.u32(0).u32(0).u32(0).u32(0);
  w.i16(m.bbox[0]).i16(m.bbox[1]).i16(m.bbox[2]).i16(m.bbox[3]);
  w.u16((m.bold ? 1 : 0) | (m.italic ? 2 : 0)).u16(8).i16(2).i16(0).i16(0);
  return w.done();
}

export function buildMaxp05(glyphs: number): Uint8Array {
  return new W().u32(0x00005000).u16(glyphs).done();
}

const checksum = (b: Uint8Array) => {
  let s = 0;
  for (let i = 0; i < b.length; i += 4) s = (s + ((b[i] << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0;
  return s;
};

/** Writes a font file from its tables (checksums and head's checkSumAdjustment computed). */
export function writeSfnt(tables: Tables, cff: boolean): Uint8Array {
  const tags = [...tables.keys()].sort();
  const n = tags.length;
  let sr = 1, es = 0;
  while (sr * 2 <= n) { sr *= 2; es++; }
  const head = 12 + n * 16;
  let size = head;
  for (const t of tags) size += (tables.get(t)!.length + 3) & ~3;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, cff ? 0x4f54544f : 0x00010000);
  dv.setUint16(4, n); dv.setUint16(6, sr * 16); dv.setUint16(8, es); dv.setUint16(10, n * 16 - sr * 16);
  let off = head;
  let headAt = -1;
  tags.forEach((t, i) => {
    const data = tables.get(t)!.slice();
    if (t === "head" && data.length >= 12) { data[8] = data[9] = data[10] = data[11] = 0; headAt = off; }
    const r = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[r + k] = t.charCodeAt(k);
    dv.setUint32(r + 4, checksum(data));
    dv.setUint32(r + 8, off);
    dv.setUint32(r + 12, data.length);
    out.set(data, off);
    off += (data.length + 3) & ~3;
  });
  if (headAt >= 0) dv.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

export { u16, i16, u32 };
