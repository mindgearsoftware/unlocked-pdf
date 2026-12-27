/**
 * Editing a line keeps its font: the editor gets the PDF's own font program (or, for a standard font, the
 * metric-compatible Liberation), and the exported line is written with the same font object at the same size,
 * baseline and spacing. Checked for an embedded TrueType (simple and CID), an embedded CFF and two standard-14 fonts.
 */
import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { diff, ink, makePdf, type Raster } from "./samples";
import { fonts, liberation, pdfjsText, rawText } from "./testkit";
import { FONT_ASCENT, type Component, type Overlay } from "./types";

const LINE = "Pretul final este 100 lei azi";
const open = async (b: Uint8Array | Promise<Uint8Array>) => Engine.open(await b, fonts);

/** What the editor does on double-click and "done": the line goes, a text in its font takes its place. */
async function edit(e: Engine, c: Component, text: string): Promise<Engine> {
  const web = e.webFont(c.font!.key);
  e.eraseComponent(0, c);
  const o: Overlay = {
    id: "edit", page: 0, kind: "text", text, size: c.size!, color: c.color as `#${string}`, bold: c.font!.bold,
    at: { x: c.origin!.x, y: c.origin!.y - c.size! * FONT_ASCENT },
    font: { ...c.font!, family: web.family },
  };
  await e.bake([o]);
  return open(e.save());
}

const lineOf = (e: Engine, start: string) => e.components(0).find((x) => x.kind === "text" && x.text?.startsWith(start))!;
const baseFont = (e: Engine, c: Component) => e.fontInfo(c.font!.key)?.baseFont;

/** Ink of the line in both renderings, and how many pixels of it differ. */
function compare(a: Raster, b: Raster, box: { x: number; y: number; w: number; h: number }, scale: number) {
  const r = { x: box.x * scale - 2, y: box.y * scale - 2, w: box.w * scale + 4, h: box.h * scale + 4 };
  return { ink: ink(a, r), changed: diff(a, b, r, 40) };
}

async function roundTrip(pdf: Uint8Array, expectBase: string, opts: { web: "program" | "std"; size: number }) {
  const e = await open(pdf);
  const c = lineOf(e, "Pretul");
  expect(c.text).toBe(LINE);
  expect(c.size).toBeCloseTo(opts.size, 3);
  expect(c.origin!.x).toBeCloseTo(72, 2);
  const base = baseFont(e, c);
  expect(base).toContain(expectBase);

  // the editor gets the font itself: a program the browser can load, or the standard font's name
  const web = e.webFont(c.font!.key);
  if (opts.web === "program") {
    expect(web.data, "font program for the editor").toBeTruthy();
    const f = fontkit.create(Buffer.from(web.data!));
    for (const ch of "Pretul final") expect(f.glyphForCodePoint(ch.codePointAt(0)!).id, ch).toBeGreaterThan(0);
  } else expect(web.std).toBeTruthy();

  const scale = 3;
  const before = await e.render(0, scale);

  // the same words written again: the line must look exactly as it did
  const same = await edit(await open(pdf), lineOf(await open(pdf), "Pretul"), LINE);
  const s = lineOf(same, "Pretul");
  expect(s.text).toBe(LINE);
  expect(baseFont(same, s)).toBe(base);
  expect(s.size).toBeCloseTo(c.size!, 2);
  expect(Math.abs(s.origin!.x - c.origin!.x)).toBeLessThan(0.05);
  expect(Math.abs(s.origin!.y - c.origin!.y)).toBeLessThan(0.05);
  const cmp = compare(before, await same.render(0, scale), c.box, scale);
  expect(cmp.ink).toBeGreaterThan(500);
  expect(cmp.changed, `pixels changed of ${cmp.ink} inked`).toBeLessThanOrEqual(Math.ceil(cmp.ink * 0.01));

  // a changed word, with Romanian letters: still the same font and size; the text reads back
  const changed = await edit(await open(pdf), lineOf(await open(pdf), "Pretul"), "Prețul final este 250 lei, în ș");
  const n = lineOf(changed, "Pre");
  expect(baseFont(changed, n)).toBe(base);
  expect(n.size).toBeCloseTo(c.size!, 2);
  // PDF.js splits items where the font changes; spaces between items are not part of the text
  expect((await pdfjsText(await changed.save()))[0].replace(/\s+/g, "")).toContain("Prețulfinaleste250lei,înș");
  expect(changed.text(0)).toContain("Prețul final este 250 lei, în ș");
  // and the untouched start of the line ("P") is drawn as before
  const head = { x: c.box.x, y: c.box.y, w: c.size! * 0.55, h: c.box.h };
  const h = compare(before, await changed.render(0, scale), head, scale);
  expect(h.changed).toBeLessThanOrEqual(Math.ceil(h.ink * 0.02));
  return { e, changed };
}

/** A simple TrueType font (WinAnsi, full program in FontFile2), as many office programs write it. */
async function simpleTrueType(): Promise<Uint8Array> {
  const bytes = liberation("LiberationSerif-Bold.ttf");
  const f = fontkit.create(Buffer.from(bytes));
  const scale = 1000 / f.unitsPerEm;
  const widths: number[] = [];
  const win = new TextDecoder("windows-1252");
  for (let c = 32; c <= 255; c++) widths.push(Math.round(f.glyphForCodePoint(win.decode(Uint8Array.of(c)).codePointAt(0)!).advanceWidth * scale));
  return makePdf([{
    content: `BT /TT1 14 Tf 0.3 Tc 72 700 Td (${LINE}) Tj ET\nBT /Helv 10 Tf 72 650 Td (alt rand) Tj ET`,
    res: (doc) => {
      const ctx = doc.context;
      const file = ctx.register(ctx.flateStream(bytes, { Length1: bytes.length }));
      const desc = ctx.register(ctx.obj({
        Type: "FontDescriptor", FontName: "ABCDEF+LiberationSerif-Bold", Flags: 34, FontBBox: [-182, -303, 1084, 1007],
        ItalicAngle: 0, Ascent: 891, Descent: -216, CapHeight: 662, StemV: 140, FontWeight: 700, FontFile2: file,
      }));
      const font = ctx.register(ctx.obj({
        Type: "Font", Subtype: "TrueType", BaseFont: "ABCDEF+LiberationSerif-Bold", FirstChar: 32, LastChar: 255,
        Widths: widths, Encoding: "WinAnsiEncoding", FontDescriptor: desc,
      }));
      return { Font: { TT1: font } };
    },
  }]);
}

/** An embedded CFF (FontFile3 /Type1C) that has only ASCII letters: ș, ț and î come from Liberation Sans. */
function cffFont(): Promise<Uint8Array> {
  const cff = new Uint8Array(readFileSync("src/engine/fixtures/test-cff.cff"));
  const f = fontkit.create(Buffer.from(liberation("LiberationSans-Regular.ttf")));
  const widths: number[] = [];
  for (let c = 32; c <= 126; c++) widths.push(Math.round(f.glyphForCodePoint(c).advanceWidth * 1000 / f.unitsPerEm));
  return makePdf([{
    content: `BT /C1 12 Tf 72 700 Td (${LINE}) Tj ET`,
    res: (doc) => {
      const ctx = doc.context;
      const file = ctx.register(ctx.flateStream(cff, { Subtype: "Type1C" }));
      const desc = ctx.register(ctx.obj({
        Type: "FontDescriptor", FontName: "FoaieTestSans", Flags: 32, FontBBox: [-203, -212, 1050, 905],
        ItalicAngle: 0, Ascent: 905, Descent: -212, CapHeight: 716, StemV: 80, FontFile3: file,
      }));
      const font = ctx.register(ctx.obj({
        Type: "Font", Subtype: "Type1", BaseFont: "FoaieTestSans", FirstChar: 32, LastChar: 126, Widths: widths,
        Encoding: "WinAnsiEncoding", FontDescriptor: desc,
      }));
      return { Font: { C1: font } };
    },
  }]);
}

describe("editing keeps the original font", () => {
  it("embedded TrueType (simple, WinAnsi, letter spacing)", async () => {
    const pdf = await simpleTrueType();
    const { e } = await roundTrip(pdf, "LiberationSerif-Bold", { web: "program", size: 14 });
    const c = lineOf(e, "Pretul");
    expect(c.font).toMatchObject({ kind: "serif", bold: true, italic: false });
    expect(c.font!.spacing).toBeCloseTo(0.3, 3);
  });

  it("embedded TrueType as a CID font (Type0, Identity-H, subset)", async () => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(liberation("LiberationSans-Italic.ttf"), { subset: true });
    doc.addPage([595, 842]).drawText(LINE, { x: 72, y: 700, size: 16, font });
    const { e, changed } = await roundTrip(await doc.save(), "LiberationSans-Italic", { web: "program", size: 16 });
    expect(lineOf(e, "Pretul").font).toMatchObject({ kind: "sans", bold: false, italic: true });
    // ț and ș are not in the subset: they come from Liberation Sans Italic, the rest stays in the original font
    const names = fontNames(await changed.save());
    expect(names.some((n) => n.includes("LiberationSans-Italic") && n !== baseFont(e, lineOf(e, "Pretul")))).toBe(true);
  });

  it("embedded CFF (FontFile3 Type1C)", async () => {
    await roundTrip(await cffFont(), "FoaieTestSans", { web: "program", size: 12 });
  });

  it("standard Helvetica, not embedded (ș through a sibling Helvetica with its own encoding)", async () => {
    const pdf = await makePdf([{ content: `BT /Helv 13 Tf 72 700 Td (${LINE}) Tj ET` }]);
    const { changed } = await roundTrip(pdf, "Helvetica", { web: "std", size: 13 });
    const names = fontNames(await changed.save());
    expect(names.filter((n) => n === "Helvetica").length).toBeGreaterThanOrEqual(2);
    expect(names.some((n) => n.includes("Liberation"))).toBe(false);
  });

  it("standard Times-Roman, not embedded", async () => {
    const pdf = await makePdf([{ content: `BT /Tim 15 Tf 72 700 Td (${LINE}) Tj ET` }]);
    await roundTrip(pdf, "Times-Roman", { web: "std", size: 15 });
  });
});

/** The BaseFont of every font in the file (object streams decompressed). */
function fontNames(bytes: Uint8Array): string[] {
  return Array.from(rawText(bytes).matchAll(/\/BaseFont\s*\/([^\s/<>[\]()]+)/g), (m) => m[1]);
}
