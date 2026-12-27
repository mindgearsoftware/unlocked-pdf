/**
 * Obiectele adăugate de om (desen, forme, text, imagini, acoperire cu alb) transformate în operatori de conținut
 * PDF. Totul se desenează în spațiul paginii (y în jos), într-un bloc `q <inversa CTM> cm … Q`, așa că aici
 * coordonatele rămân cele din editor. Fără MuPDF: funcții pure, testabile.
 */
import { FONT_ASCENT, LINE_HEIGHT, type Box, type Hex, type Overlay, type Pt, type TableObject } from "./types";

/** Resursele cerute de un obiect: stări grafice (transparență, amestec), fonturile, imaginea. */
export type Needs = { alpha?: { a: number; multiply: boolean }; fonts?: ("regular" | "bold")[]; image?: true };
/** Resource names prepared by the engine for one object. */
export type Names = {
  gs?: string; font?: string; fontBold?: string; image?: string;
  /** text in a PDF's own font: the showing operators of one line (font switches included) and the text state */
  runs?: (line: string) => string; textState?: string;
};
/** Text to glyph ids (Identity-H, two bytes per glyph) in the regular or the bold font. */
export type Glyphs = (s: string, bold: boolean) => number[];

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

export function rgb(hex: Hex): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const v = m ? parseInt(m[1], 16) : 0;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const stroke = (hex: Hex) => rgb(hex).map(f).join(" ") + " RG";
const fill = (hex: Hex) => rgb(hex).map(f).join(" ") + " rg";

function polyline(points: Pt[]): string {
  if (points.length === 0) return "";
  const [p0, ...rest] = points;
  // un singur punct (un clic): un segment de lungime zero, desenat ca punct rotund
  const tail = rest.length ? rest : [p0];
  return `${f(p0.x)} ${f(p0.y)} m ` + tail.map((p) => `${f(p.x)} ${f(p.y)} l`).join(" ");
}

/** Elipsa înscrisă în casetă, din patru curbe Bézier. */
function ellipse(x: number, y: number, w: number, h: number): string {
  const k = 0.5522847498;
  const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry;
  const ox = rx * k, oy = ry * k;
  return [
    `${f(cx + rx)} ${f(cy)} m`,
    `${f(cx + rx)} ${f(cy + oy)} ${f(cx + ox)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} c`,
    `${f(cx - ox)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + oy)} ${f(cx - rx)} ${f(cy)} c`,
    `${f(cx - rx)} ${f(cy - oy)} ${f(cx - ox)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} c`,
    `${f(cx + ox)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - oy)} ${f(cx + rx)} ${f(cy)} c h`,
  ].join(" ");
}

/** Vârful săgeții: un triunghi plin la `to`, pe direcția liniei. */
export function arrowHead(from: Pt, to: Pt, width: number): Pt[] {
  const len = Math.max(8, width * 4);
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = Math.PI / 7;
  return [
    to,
    { x: to.x - len * Math.cos(ang - spread), y: to.y - len * Math.sin(ang - spread) },
    { x: to.x - len * Math.cos(ang + spread), y: to.y - len * Math.sin(ang + spread) },
  ];
}

export function needs(o: Overlay): Needs {
  switch (o.kind) {
    case "ink":
      return o.opacity < 1 ? { alpha: { a: o.opacity, multiply: false } } : {};
    case "marker":
      return { alpha: { a: 0.4, multiply: true } };
    case "text":
      return { fonts: [o.bold ? "bold" : "regular"] };
    case "table":
      return { fonts: o.header ? ["regular", "bold"] : ["regular"] };
    case "image":
      return { image: true };
    default:
      return {};
  }
}

/**
 * Operatorii unui obiect. `names` dă numele resurselor pregătite de motor: starea grafică (`gs`), fontul (`font`)
 * și imaginea (`image`); `glyphs` transformă textul în identificatori de glife (fontul e Identity-H, 2 octeți pe glifă).
 */
export function ops(o: Overlay, names: Names, glyphs?: Glyphs): string {
  const gs = names.gs ? `/${names.gs} gs ` : "";
  switch (o.kind) {
    case "ink":
    case "marker":
      return `q ${gs}1 J 1 j ${f(o.width)} w ${stroke(o.color)} ${polyline(o.points)} S Q`;
    case "rect":
    case "ellipse": {
      const b = o.box;
      const path = o.kind === "rect" ? `${f(b.x)} ${f(b.y)} ${f(b.w)} ${f(b.h)} re` : ellipse(b.x, b.y, b.w, b.h);
      const paint = o.fill ? (o.width > 0 ? "B" : "f") : "S";
      return `q 1 j ${f(o.width)} w ${stroke(o.color)} ${o.fill ? fill(o.fill) : ""} ${path} ${paint} Q`;
    }
    case "line":
    case "arrow": {
      let out = `q 1 J 1 j ${f(o.width)} w ${stroke(o.color)} ${polyline([o.from, o.to])} S`;
      if (o.kind === "arrow") {
        const [a, b, c] = arrowHead(o.from, o.to, o.width);
        out += ` ${fill(o.color)} ${f(a.x)} ${f(a.y)} m ${f(b.x)} ${f(b.y)} l ${f(c.x)} ${f(c.y)} l h f`;
      }
      return out + " Q";
    }
    case "whiteout": {
      const b = o.box;
      return `q ${fill(o.color)} ${f(b.x)} ${f(b.y)} ${f(b.w)} ${f(b.h)} re f Q`;
    }
    case "image": {
      // imaginea se desenează în pătratul unitate; y în jos, deci înălțimea negativă o ține dreaptă
      const b = o.box;
      return `q ${f(b.w)} 0 0 ${f(-b.h)} ${f(b.x)} ${f(b.y + b.h)} cm /${names.image} Do Q`;
    }
    case "text": {
      if (names.runs && names.font) return `q ${textOps(o.text, o.at, o.size, o.color, names.font, null, names.runs, names.textState)} Q`;
      if (!names.font || !glyphs) return "";
      return `q ${textOps(o.text, o.at, o.size, o.color, names.font, (s) => glyphs(s, o.bold))} Q`;
    }
    case "table":
      return tableOps(o, names, glyphs);
    case "note":
      // notes are annotations, not page content: the engine writes them separately
      return "";
  }
}

/** Lines of text from the top-left corner `at`; Tm with y flipped, since page space has y going down. */
function textOps(text: string, at: Pt, size: number, color: Hex, font: string, glyphs: ((s: string) => number[]) | null,
  runs?: (line: string) => string, state?: string): string {
  const out = [`BT ${fill(color)} /${font} ${f(size)} Tf${state ? " " + state : ""}`];
  text.split("\n").forEach((line, i) => {
    const base = at.y + size * (FONT_ASCENT + i * LINE_HEIGHT);
    if (runs) {
      if (line) out.push(`1 0 0 -1 ${f(at.x)} ${f(base)} Tm ${runs(line)}`);
      return;
    }
    const hex = glyphs!(line).map((g) => g.toString(16).padStart(4, "0")).join("");
    if (hex) out.push(`1 0 0 -1 ${f(at.x)} ${f(base)} Tm <${hex}> Tj`);
  });
  out.push("ET");
  return out.join(" ");
}

// ------------------------------------------------------------------------------------------------- tables

/** Inner padding of a table cell, in points. */
export const CELL_PAD = 3;
export const HEADER_TINT = "#efe7d6";

type Grid = Pick<TableObject, "box" | "rows" | "cols" | "colW">;

/** The grid lines of a table: x of every column edge (cols + 1) and y of every row edge (rows + 1). */
export function tableGrid(t: Grid): { xs: number[]; ys: number[] } {
  const fr = t.colW && t.colW.length === t.cols && t.colW.every((v) => v > 0) ? t.colW : Array<number>(t.cols).fill(1);
  const sum = fr.reduce((a, b) => a + b, 0);
  const xs = [t.box.x];
  let acc = 0;
  for (const w of fr) { acc += w; xs.push(t.box.x + (t.box.w * acc) / sum); }
  const ys = Array.from({ length: t.rows + 1 }, (_, i) => t.box.y + (t.box.h * i) / t.rows);
  return { xs, ys };
}

export function cellBox(t: Grid, r: number, c: number): Box {
  const { xs, ys } = tableGrid(t);
  return { x: xs[c], y: ys[r], w: xs[c + 1] - xs[c], h: ys[r + 1] - ys[r] };
}

/** Which cell a point falls in, or null outside the table. */
export function cellAt(t: Grid, p: Pt): { r: number; c: number } | null {
  const { xs, ys } = tableGrid(t);
  if (p.x < xs[0] || p.x > xs[xs.length - 1] || p.y < ys[0] || p.y > ys[ys.length - 1]) return null;
  let c = 0, r = 0;
  while (c < t.cols - 1 && p.x > xs[c + 1]) c++;
  while (r < t.rows - 1 && p.y > ys[r + 1]) r++;
  return { r, c };
}

/** Where the text of a cell starts: left padding, vertically centred (never above the top padding). */
export function cellTextAt(t: TableObject, r: number, c: number): Pt {
  const b = cellBox(t, r, c);
  const lines = (t.cells[r]?.[c] ?? "").split("\n").length;
  const h = lines * t.size * LINE_HEIGHT;
  return { x: b.x + CELL_PAD, y: b.y + Math.max(CELL_PAD * 0.5, (b.h - h) / 2) };
}

/** A new empty rows × cols table filling `box`. */
export function newTable(box: Box, rows: number, cols: number, size: number, color: Hex): TableObject {
  return {
    kind: "table", box, rows, cols, size, color, border: color, fill: "#ffffff", header: true,
    cells: Array.from({ length: rows }, () => Array<string>(cols).fill("")),
  };
}

/**
 * A row or column added (delta 1) or removed (delta -1) at index `at` (default: the end), keeping the text of the
 * other cells; the table grows or shrinks by that row or column, so the rest keeps its size.
 */
export function resizeTable<T extends TableObject>(t: T, what: "row" | "col", delta: 1 | -1, at?: number): T {
  const n = what === "row" ? t.rows : t.cols;
  if (n + delta < 1) return t;
  const i = Math.max(0, Math.min(at ?? (delta > 0 ? n : n - 1), delta > 0 ? n : n - 1));
  if (what === "row") {
    const rowH = t.box.h / t.rows;
    const cells = t.cells.map((r) => r.slice());
    if (delta > 0) cells.splice(i, 0, Array<string>(t.cols).fill(""));
    else cells.splice(i, 1);
    return { ...t, rows: n + delta, cells, box: { ...t.box, h: rowH * (n + delta) } };
  }
  const fr = t.colW && t.colW.length === t.cols ? t.colW.slice() : Array<number>(t.cols).fill(1);
  const sum = fr.reduce((a, b) => a + b, 0);
  let change: number;
  if (delta > 0) { change = sum / t.cols; fr.splice(i, 0, change); } else { change = -fr[i]; fr.splice(i, 1); }
  const cells = t.cells.map((r) => { const x = r.slice(); if (delta > 0) x.splice(i, 0, ""); else x.splice(i, 1); return x; });
  return { ...t, cols: n + delta, cells, colW: fr, box: { ...t.box, w: (t.box.w * (sum + change)) / sum } };
}

function tableOps(t: TableObject, names: Names, glyphs?: Glyphs): string {
  const { xs, ys } = tableGrid(t);
  const x0 = xs[0], x1 = xs[xs.length - 1], y0 = ys[0], y1 = ys[ys.length - 1];
  const out = ["q"];
  if (t.fill) out.push(`${fill(t.fill)} ${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)} re f`);
  if (t.header) out.push(`${fill(HEADER_TINT)} ${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(ys[1] - y0)} re f`);
  const grid = [...xs.map((x) => `${f(x)} ${f(y0)} m ${f(x)} ${f(y1)} l`), ...ys.map((y) => `${f(x0)} ${f(y)} m ${f(x1)} ${f(y)} l`)];
  out.push(`0.75 w 0 J ${stroke(t.border)} ${grid.join(" ")} S`);
  if (glyphs && names.font) {
    for (let r = 0; r < t.rows; r++) for (let c = 0; c < t.cols; c++) {
      const text = t.cells[r]?.[c] ?? "";
      if (!text.trim()) continue;
      const bold = t.header && r === 0 && Boolean(names.fontBold);
      const b = cellBox(t, r, c);
      const font = bold ? names.fontBold! : names.font;
      // clipped to its cell, so long text never spills over the neighbours
      out.push(`q ${f(b.x)} ${f(b.y)} ${f(b.w)} ${f(b.h)} re W n ${textOps(text, cellTextAt(t, r, c), t.size, t.color, font, (s) => glyphs(s, bold))} Q`);
    }
  }
  out.push("Q");
  return out.join(" ");
}

/** Matricea `cm` care duce spațiul paginii în spațiul PDF: inversa CTM-ului paginii. */
export function invert(m: [number, number, number, number, number, number]): [number, number, number, number, number, number] {
  const [a, b, c, d, e, g] = m;
  const det = a * d - b * c;
  if (!det) return [1, 0, 0, 1, 0, 0];
  return [d / det, -b / det, -c / det, a / det, (c * g - d * e) / det, (b * e - a * g) / det];
}

export function cm(m: [number, number, number, number, number, number]): string {
  return m.map(f).join(" ") + " cm";
}
