/**
 * Page numbers: one text object per page, so they can be moved, restyled or deleted like any other text and are
 * undone in one step. Pure (the caller passes the text measurer), so it is tested in Node.
 */
import { LINE_HEIGHT, type Hex, type OverlayBody, type PageInfo, type TextObject } from "./engine/types";

export type NumberPosition = "bottom-center" | "bottom-right" | "bottom-left" | "top-center" | "top-right";
export type NumberFormat = "n" | "n-of" | "page-n" | "page-n-of";

export type NumberOptions = {
  position: NumberPosition;
  format: NumberFormat;
  /** the number printed on the first numbered page */
  start: number;
  /** leave the first page (a cover) without a number; numbering then starts on page 2 */
  skipFirst: boolean;
  size: number;
  color: Hex;
  /** distance from the page edge, in points */
  margin: number;
};

export const DEFAULT_NUMBERS: NumberOptions = {
  position: "bottom-center", format: "n", start: 1, skipFirst: false, size: 10, color: "#3a3a3a", margin: 28,
};

/** The label for page `n` of `total`; `words` are the translated "Page {n}" / "Page {n} of {total}" patterns. */
export function numberLabel(format: NumberFormat, n: number, total: number, words: { page: string; pageOf: string }): string {
  const fill = (s: string) => s.replace("{n}", String(n)).replace("{total}", String(total));
  switch (format) {
    case "n": return String(n);
    case "n-of": return `${n} / ${total}`;
    case "page-n": return fill(words.page);
    case "page-n-of": return fill(words.pageOf);
  }
}

/**
 * The text objects for every page. `measure` gives a string's width in points at the given size (the editor uses the
 * same font as the PDF, so centred numbers stay centred in the file).
 */
export function pageNumbers(
  pages: PageInfo[], o: NumberOptions, words: { page: string; pageOf: string },
  measure: (text: string, size: number) => number,
): { page: number; body: TextObject }[] {
  const first = o.skipFirst ? 1 : 0;
  const total = pages.length - first + o.start - 1;
  const out: { page: number; body: TextObject }[] = [];
  for (let i = first; i < pages.length; i++) {
    const { width: W, height: H } = pages[i];
    const text = numberLabel(o.format, i - first + o.start, total, words);
    const w = measure(text, o.size);
    const h = o.size * LINE_HEIGHT;
    const [v, hz] = o.position.split("-") as ["top" | "bottom", "left" | "center" | "right"];
    const x = hz === "left" ? o.margin : hz === "right" ? W - o.margin - w : (W - w) / 2;
    const y = v === "top" ? o.margin - h / 2 : H - o.margin - h / 2;
    out.push({ page: i, body: { kind: "text", at: { x: round(x), y: round(y) }, text, size: o.size, color: o.color, bold: false } });
  }
  return out;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Type guard for callers that keep the bodies as generic overlays. */
export const isText = (b: OverlayBody): b is TextObject => b.kind === "text";
