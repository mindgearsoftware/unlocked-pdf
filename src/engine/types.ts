/**
 * Tipurile comune motorului (worker-ul cu MuPDF) și interfeței.
 *
 * Toate coordonatele sunt în „spațiul paginii” al MuPDF: puncte tipografice (1/72 inch), originea în colțul din
 * stânga-sus al paginii așa cum se vede (rotația și CropBox-ul sunt deja aplicate), y crește în jos. Interfața le
 * înmulțește doar cu zoom-ul; motorul le duce înapoi în spațiul PDF la scriere (inversa `page.getTransform()`).
 */

export type Box = { x: number; y: number; w: number; h: number };
export type Pt = { x: number; y: number };

/** Culoare ca „#rrggbb”. */
export type Hex = string;

export type InkObject = { kind: "ink"; points: Pt[]; color: Hex; width: number; opacity: number };
export type MarkerObject = { kind: "marker"; points: Pt[]; color: Hex; width: number };
export type ShapeObject = {
  kind: "rect" | "ellipse";
  box: Box;
  color: Hex;
  width: number;
  /** umplere; null = doar contur */
  fill: Hex | null;
};
export type LineObject = { kind: "line" | "arrow"; from: Pt; to: Pt; color: Hex; width: number };
export type TextObject = {
  kind: "text";
  /** colțul din stânga-sus al casetei */
  at: Pt;
  text: string;
  size: number;
  color: Hex;
  bold: boolean;
  /** text edited in place: written in the PDF's own font (missing letters from the closest bundled font) */
  font?: OrigFont;
};

/** Which bundled font (Liberation) is closest to a PDF font: for letters the original cannot write. */
export type FontStyle = { kind: "sans" | "serif" | "mono"; bold: boolean; italic: boolean };

/**
 * The font a line of the PDF was written in, as the editor keeps it. `key` names the font object in the document;
 * `family` is the browser font made from it (empty when the program could not be read: the closest bundled font is
 * shown then). `spacing`/`words` are the character and word spacing in points, `scale` the horizontal scaling.
 */
export type OrigFont = FontStyle & { key: string; name: string; family: string; spacing: number; words: number; scale: number };
export type ImageObject = {
  kind: "image";
  box: Box;
  /** PNG sau JPEG, așa cum l-a dat omul (semnătura desenată e PNG) */
  bytes: Uint8Array;
  mime: string;
};
export type WhiteoutObject = { kind: "whiteout"; box: Box; color: Hex };
/**
 * A table drawn into the page: a grid of `rows` × `cols` cells inside `box`, rows of equal height, columns by
 * `colW` (relative widths, equal when missing). `cells[r][c]` is the text of a cell (may contain line breaks).
 */
export type TableObject = {
  kind: "table";
  box: Box;
  rows: number;
  cols: number;
  cells: string[][];
  colW?: number[];
  size: number;
  color: Hex;
  border: Hex;
  /** background of the cells; null = transparent */
  fill: Hex | null;
  /** first row in bold on a tinted background */
  header: boolean;
};
/** A comment: a sticky note at `at`, written into the PDF as a real Text annotation (every viewer lists it). */
export type NoteObject = { kind: "note"; at: Pt; text: string; color: Hex };

export type OverlayBody = InkObject | MarkerObject | ShapeObject | LineObject | TextObject | ImageObject | WhiteoutObject | TableObject | NoteObject;
/** `locked`: the object stays put (no move or resize) until unlocked from its menu. */
export type Overlay = OverlayBody & { id: string; page: number; locked?: boolean };

/** Un element găsit pe pagină: un rând de text, o imagine sau un desen (linie, chenar, formă). */
export type Component = {
  kind: "text" | "image" | "path";
  box: Box;
  text?: string;
  /** text lines: the font, size, colour and baseline (first glyph's origin) of the line */
  font?: Omit<OrigFont, "family">;
  size?: number;
  color?: Hex;
  origin?: Pt;
};

/** Ce șterge radiera / „Elimină element”. */
export type EraseWhat = { text: boolean; images: boolean; paths: boolean };

export type PageInfo = { width: number; height: number };

/** A search hit: the page and the boxes of the matched words (several when the match wraps). */
export type Hit = { page: number; boxes: Box[] };

/** An AcroForm field widget of a page, as the form-filling UI needs it. `index` = position in page.getWidgets(). */
export type Field = {
  page: number;
  index: number;
  name: string;
  type: "text" | "checkbox" | "radio" | "choice" | "signature" | "button";
  box: Box;
  value: string;
  /** checkbox / radio: whether it is ticked */
  on: boolean;
  options: string[];
  multiline: boolean;
  readOnly: boolean;
};

/** Metricile fontului folosit la text (Noto Sans): ca editorul și PDF-ul să așeze rândurile la fel. */
export const FONT_ASCENT = 1.069;
export const FONT_DESCENT = 0.293;
export const LINE_HEIGHT = FONT_ASCENT + FONT_DESCENT;
