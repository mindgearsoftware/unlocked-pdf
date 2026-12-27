/**
 * Real redaction: after export, the redacted text is found neither by PDF.js nor anywhere in the file's bytes (every
 * stream decompressed, hex strings decoded), while the text around it stays, in place.
 */
import { PDFDocument, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { diff, ink, jpg, makePdf, near, png, picture, px } from "./samples";
import { decodedStrings, fonts, liberation, pdfjsText, rawText } from "./testkit";
import type { Box } from "./types";

const ALL = { text: true, images: true, paths: true };
const open = async (b: Uint8Array | Promise<Uint8Array>) => Engine.open(await b, fonts);

/** Redacts every occurrence of `secret` (the boxes search finds), exports, and checks the result. */
async function redactWord(bytes: Uint8Array, secret: string, keep: string[], page = 0) {
  const e = await open(bytes);
  const hits = e.search(secret).filter((h) => h.page === page);
  expect(hits.length, `"${secret}" is on the page before`).toBeGreaterThan(0);
  const before = Object.fromEntries(keep.map((k) => [k, e.search(k)[0]?.boxes[0]]));
  e.erase(page, hits.flatMap((h) => h.boxes), ALL);
  const out = await e.save();
  await expectGone(out, secret, keep);
  // the words around it did not move
  const again = await open(out);
  for (const k of keep) {
    const b = again.search(k)[0]?.boxes[0];
    expect(b, `"${k}" still found`).toBeTruthy();
    expect(Math.abs(b.x - before[k].x) + Math.abs(b.y - before[k].y), `"${k}" in place`).toBeLessThan(0.05);
  }
  return { out, again };
}

async function expectGone(out: Uint8Array, secret: string, keep: string[]) {
  const text = (await pdfjsText(out)).join("\n");
  const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  expect(squash(text)).not.toContain(squash(secret));
  for (const k of keep) expect(squash(text)).toContain(squash(k));
  const raw = rawText(out);
  const all = raw + "\n" + decodedStrings(raw);
  expect(all).not.toContain(secret);
  // no fragment of it either (strings split by kerning are written as pieces)
  if (secret.length >= 6) expect(all).not.toContain(secret.slice(1, -1));
}

describe("redaction removes what the zone covers, from the file", () => {
  it("simple text (Helvetica, Tj)", async () => {
    const pdf = await makePdf([{ content: "BT /Helv 12 Tf 72 700 Td (Nume: Ion Popescu CNP 1850101123456 Adresa Iasi) Tj ET\nBT /Helv 12 Tf 72 680 Td (Randul de dedesubt ramane) Tj ET" }]);
    await redactWord(pdf, "1850101123456", ["Nume: Ion Popescu CNP", "Adresa Iasi", "Randul de dedesubt ramane"]);
  });

  it("text in a CID font (Type0, Identity-H, embedded subset with ToUnicode)", async () => {
    const doc = await PDFDocument.create();
    const { default: fontkit } = await import("@pdf-lib/fontkit");
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(liberation("LiberationSans-Regular.ttf"), { subset: true });
    const page = doc.addPage([595, 842]);
    page.drawText("Codul secret 4471 rămâne la țară", { x: 72, y: 700, size: 14, font });
    page.drawText("Alt rând cu ș și ț", { x: 72, y: 670, size: 14, font });
    await redactWord(await doc.save(), "4471", ["Codul secret", "rămâne la țară", "Alt rând cu ș și ț"]);
  });

  it("TJ with kerning between the pieces", async () => {
    const pdf = await makePdf([{ content: "BT /Helv 12 Tf 72 700 Td [(Par) -20 (ola: ) 30 (Sec) 15 (ret) -40 (Word77) 25 ( gata) -10 ( aici)] TJ ET" }]);
    await redactWord(pdf, "SecretWord77", ["Parola:", "gata aici"]);
  });

  it("rotated text (90° and 30°)", async () => {
    const pdf = await makePdf([{ content:
      "BT /Helv 14 Tf 0 1 -1 0 300 200 Tm (Sus ascunsA final) Tj ET\n" +
      "BT /Helv 14 Tf 0.866 0.5 -0.5 0.866 100 500 Tm (Rotit          tainaB          capat) Tj ET" }]);
    await redactWord(pdf, "ascunsA", ["Sus", "final"]);
    await redactWord(pdf, "tainaB", ["Rotit", "capat"]);
  });

  it("a whole image, covered by the zone, leaves the file", async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedPng(png(100, 80));
    const page = doc.addPage([595, 842]);
    page.drawImage(img, { x: 100, y: 600, width: 100, height: 80 });
    const e = await open(await doc.save());
    const im = e.components(0).find((c) => c.kind === "image")!;
    expect(im.box).toMatchObject({ x: 100, y: 162, w: 100, h: 80 });
    e.erase(0, [{ x: 90, y: 150, w: 130, h: 110 }], ALL);
    const out = await e.save();
    expect(rawText(out)).not.toMatch(/\/Subtype\s*\/Image/);
    const r = await (await open(out)).render(0, 1);
    expect(px(r, 150, 200)).toEqual([255, 255, 255]);
  });

  it("a partly covered image keeps only its pixels outside the zone (PNG and JPEG)", async () => {
    for (const kind of ["png", "jpg"] as const) {
      const doc = await PDFDocument.create();
      const img = kind === "png" ? await doc.embedPng(png(200, 100)) : await doc.embedJpg(jpg(200, 100, 95));
      const page = doc.addPage([595, 842]);
      page.drawImage(img, { x: 100, y: 600, width: 200, height: 100 });
      const src = await doc.save();
      const original = (doc.context.lookup(img.ref) as PDFRawStream).contents;
      const e = await open(src);
      // the red (left) half, in page space: x 100..200, y 142..242
      const zone: Box = { x: 95, y: 130, w: 105, h: 130 };
      e.erase(0, [zone], ALL);
      const out = await e.save();
      const r = await (await open(out)).render(0, 1);
      expect(near(px(r, 150, 190), [255, 255, 255], 12), `${kind}: covered part is white`).toBe(true);
      expect(near(px(r, 260, 190), [0, 0, 255]), `${kind}: the rest is still there`).toBe(true);
      // the original image data is nowhere in the file: the image was written again
      expect(Buffer.from(out).indexOf(Buffer.from(original.subarray(0, 64)))).toBe(-1);
      expect(rawText(out).match(/\/Subtype\s*\/Image/g)).toHaveLength(1);
    }
  });

  it("text inside a form XObject (the form is copied, the original goes)", async () => {
    const pdf = await makePdf([{
      content: "q 1 0 0 1 72 600 cm /Fm1 Do Q\nBT /Helv 12 Tf 72 560 Td (Text pe pagina) Tj ET",
      res: (doc) => {
        const helv = doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
        const form = doc.context.flateStream("BT /Helv 12 Tf 0 0 Td (Formular cu parolaXYZ si restul) Tj ET", {
          Type: "XObject", Subtype: "Form", BBox: [0, -5, 400, 20], Resources: { Font: { Helv: helv } },
        });
        return { XObject: { Fm1: doc.context.register(form) } };
      },
    }]);
    await redactWord(pdf, "parolaXYZ", ["Formular cu", "si restul", "Text pe pagina"]);
  });

  it("annotations, links and form fields in the zone are removed, the others stay", async () => {
    const pdf = await makePdf([{
      content: "BT /Helv 12 Tf 72 700 Td (Vezi linkul aici) Tj ET",
      annots: (doc) => [
        doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [72, 695, 200, 712], A: { S: "URI", URI: doc.context.obj("https://example.com/secretlink") } })),
        doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "FreeText", Rect: [72, 600, 250, 630], Contents: doc.context.obj("nota cu secretnota") , DA: doc.context.obj("/Helv 10 Tf 0 g") })),
        doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Text", Rect: [400, 400, 420, 420], Contents: doc.context.obj("ramane") })),
      ],
    }]);
    const e = await open(pdf);
    e.erase(0, [{ x: 60, y: 120, w: 220, h: 130 }], ALL);
    const out = await e.save();
    const raw = rawText(out);
    expect(raw).not.toContain("secretlink");
    expect(raw + decodedStrings(raw)).not.toContain("secretnota");
    expect(raw + decodedStrings(raw)).toContain("ramane");
    const again = await PDFDocument.load(out);
    expect(again.getPage(0).node.Annots()?.size()).toBe(1);
  });

  it("optionally leaves a black box (classic redaction) and blackens the pixels", async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedPng(png(200, 100, picture(200, 100, () => [0, 160, 0])));
    const page = doc.addPage([595, 842]);
    page.drawImage(img, { x: 100, y: 600, width: 200, height: 100 });
    const e = await open(await doc.save());
    e.erase(0, [{ x: 150, y: 150, w: 60, h: 60 }], ALL, true);
    const r = await (await open(await e.save())).render(0, 1);
    expect(near(px(r, 180, 180), [0, 0, 0], 12)).toBe(true);
    expect(near(px(r, 120, 160), [0, 160, 0])).toBe(true);
  });

  it("a real multi-page document with Romanian diacritics: only the zone changes", async () => {
    const doc = await PDFDocument.create();
    const { default: fontkit } = await import("@pdf-lib/fontkit");
    doc.registerFontkit(fontkit);
    const serif = await doc.embedFont(liberation("LiberationSerif-Regular.ttf"), { subset: true });
    const bold = await doc.embedFont(liberation("LiberationSerif-Bold.ttf"), { subset: true });
    const lines = [
      ["Contract de închiriere nr. 17", "Încheiat astăzi la București, între părțile de mai jos."],
      ["Numele: Ștefan Țăranu, CNP 2900101000000, domiciliat în Iași.", "Chiriașul plătește lunar până pe data de 5."],
      ["Anexa: inventarul bunurilor", "Mașina de spălat, frigiderul și două scaune."],
    ];
    for (const [title, body] of lines) {
      const p = doc.addPage([595, 842]);
      p.drawText(title, { x: 72, y: 760, size: 16, font: bold });
      p.drawText(body, { x: 72, y: 730, size: 12, font: serif });
    }
    const src = await doc.save();
    const before = await pdfjsText(src);
    const { out, again } = await redactWord(src, "2900101000000", ["Numele: Ștefan Țăranu, CNP", ", domiciliat în Iași.", "Chiriașul plătește lunar"], 1);
    const after = await pdfjsText(out);
    expect(after[0]).toBe(before[0]);
    expect(after[2]).toBe(before[2]);
    expect(again.pages()).toHaveLength(3);
  });

  it("what the editor shows is what is exported, and nothing outside the zones changes", async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedJpg(jpg(240, 120, 92, picture(240, 120, (x, y) => [x, y * 2, 200])));
    const page = doc.addPage([595, 842]);
    const font = await doc.embedFont("Helvetica");
    page.drawImage(img, { x: 80, y: 560, width: 240, height: 120 });
    page.drawText("Rand de text care trece prin zona de sters si mai departe", { x: 60, y: 700, size: 13, font });
    page.drawRectangle({ x: 350, y: 560, width: 120, height: 60, color: { type: "RGB", red: 0.2, green: 0.4, blue: 0.8 } as never });
    const e = await open(await doc.save());
    const before = await e.render(0, 1);
    const zones: Box[] = [{ x: 150, y: 120, w: 90, h: 110 }];
    e.erase(0, zones, ALL);
    const shown = await e.render(0, 1);
    const exported = await (await open(await e.save())).render(0, 1);
    // the editor's picture and the exported file's are the same, pixel for pixel
    expect(diff(shown, exported, undefined, 0)).toBe(0);
    // outside the zone (2 px of antialiasing left aside) nothing changed
    const z = zones[0];
    const mask = { ...before, pixels: before.pixels.slice() };
    const other = { ...shown, pixels: shown.pixels.slice() };
    for (let y = Math.floor(z.y) - 2; y < Math.ceil(z.y + z.h) + 2; y++) for (let x = Math.floor(z.x) - 2; x < Math.ceil(z.x + z.w) + 2; x++) {
      const i = (y * before.width + x) * 4;
      for (let k = 0; k < 3; k++) { mask.pixels[i + k] = 0; other.pixels[i + k] = 0; }
    }
    // letters cut by the zone are removed whole: leave their line out of this comparison
    const line = { x: 0, y: 125, w: 595, h: 22 };
    for (let y = line.y; y < line.y + line.h; y++) for (let x = 0; x < before.width; x++) {
      const i = (y * before.width + x) * 4;
      for (let k = 0; k < 3; k++) { mask.pixels[i + k] = 0; other.pixels[i + k] = 0; }
    }
    expect(diff(mask, other)).toBe(0);
    // and inside the zone the picture is gone (white)
    expect(ink(shown, { x: z.x + 3, y: z.y + 30, w: z.w - 6, h: z.h - 40 })).toBe(0);
  });
});
