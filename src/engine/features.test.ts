import { PDFArray, PDFDict, PDFDocument as LibDoc, PDFHexString, PDFName, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import forge from "node-forge";
import { cellAt, cellBox, newTable, resizeTable, tableGrid } from "./content";
import { Engine, quadBox } from "./engine";
import { makePdf } from "./samples";
import { readCertificate, signatureInfo, signPdf } from "./sign";
import { fonts } from "./testkit";
import type { Overlay, TableObject } from "./types";

function sample(): Promise<Uint8Array> {
  return makePdf([
    { content: "BT /Helv 14 Tf 72 720 Td (Contract de inchiriere) Tj ET\nBT /Helv 12 Tf 72 690 Td (Chiria se plateste lunar. Contract valabil.) Tj ET" },
    { content: "BT /Helv 14 Tf 72 720 Td (Anexa la contract) Tj ET" },
  ]);
}

const open = async (b: Uint8Array | Promise<Uint8Array>) => Engine.open(await b, fonts);
const reopen = async (e: Engine) => Engine.open(await e.save(), fonts);

describe("tables", () => {
  const t: TableObject = { ...newTable({ x: 100, y: 200, w: 300, h: 90 }, 3, 3, 10, "#1a1a1a"), colW: [2, 1, 1] };

  it("lays out the grid from relative column widths", () => {
    const g = tableGrid(t);
    expect(g.xs).toEqual([100, 250, 325, 400]);
    expect(g.ys).toEqual([200, 230, 260, 290]);
    expect(cellBox(t, 1, 2)).toEqual({ x: 325, y: 230, w: 75, h: 30 });
    expect(cellAt(t, { x: 260, y: 285 })).toEqual({ r: 2, c: 1 });
    expect(cellAt(t, { x: 90, y: 285 })).toBeNull();
  });

  it("adds and removes rows and columns, keeping the other cells", () => {
    const filled = { ...t, cells: [["a", "b", "c"], ["d", "e", "f"], ["g", "h", "i"]] };
    const moreRows = resizeTable(filled, "row", 1, 1);
    expect(moreRows.rows).toBe(4);
    expect(moreRows.box.h).toBe(120);
    expect(moreRows.cells.map((r) => r[0])).toEqual(["a", "", "d", "g"]);
    const fewerCols = resizeTable(filled, "col", -1, 0);
    expect(fewerCols.cols).toBe(2);
    expect(fewerCols.cells[1]).toEqual(["e", "f"]);
    expect(fewerCols.box.w).toBe(150); // the 2/4 column went away
    expect(resizeTable(resizeTable(newTable(t.box, 1, 1, 10, "#000000"), "row", -1), "col", -1).rows).toBe(1);
  });

  it("writes the table and its text (bold header, diacritics) into the page", async () => {
    const e = await open(sample());
    const table: Overlay = { ...t, id: "t", page: 0, cells: [["Produs", "Cant.", "Preț"], ["Ștampilă", "2", "15"], ["Hârtie", "10", "3"]] };
    await e.bake([table]);
    const again = await reopen(e);
    const out = again.text(0);
    for (const w of ["Produs", "Preț", "Ștampilă", "Hârtie", "15"]) expect(out).toContain(w);
    // the grid lines are there as drawings
    expect(again.components(0).filter((c) => c.kind === "path").length).toBeGreaterThan(0);
    const cell = again.components(0).find((c) => c.text?.startsWith("Ștampilă"))!;
    expect(cell.box.x).toBeGreaterThan(100);
    expect(cell.box.y).toBeGreaterThan(230);
    expect(cell.box.y).toBeLessThan(260);
  });
});

describe("notes", () => {
  it("become Text annotations with the comment", async () => {
    const e = await open(sample());
    await e.bake([{ id: "n", page: 1, kind: "note", at: { x: 400, y: 100 }, text: "De verificat suma, țară", color: "#e5a50a" }]);
    const again = await reopen(e);
    const page = again.doc.getPage(1).node;
    const annots = page.lookup(PDFName.of("Annots"), PDFArray);
    expect(annots.size()).toBe(1);
    const a = annots.lookup(0, PDFDict);
    expect(a.get(PDFName.of("Subtype"))).toBe(PDFName.of("Text"));
    const contents = a.lookup(PDFName.of("Contents"));
    expect((contents as PDFHexString | PDFString).decodeText()).toBe("De verificat suma, țară");
    const r = a.lookup(PDFName.of("Rect"), PDFArray).asArray().map((x) => Number(x.toString()));
    expect(Math.abs(r[0] - 400)).toBeLessThan(2);
    expect(Math.abs(842 - r[3] - 100)).toBeLessThan(2);
    // it has its own appearance, so every viewer draws the icon
    expect(a.lookup(PDFName.of("AP"), PDFDict).has(PDFName.of("N"))).toBe(true);
  });
});

describe("search", () => {
  it("finds every occurrence on every page, case-insensitive", async () => {
    const e = await open(sample());
    const hits = e.search("contract");
    expect(hits.map((h) => h.page)).toEqual([0, 0, 1]);
    for (const h of hits) {
      expect(h.boxes.length).toBeGreaterThan(0);
      expect(h.boxes[0].w).toBeGreaterThan(20);
    }
    // page space: y grows down, the first line is near the top
    expect(hits[0].boxes[0].y).toBeLessThan(130);
    expect(e.search("   ")).toEqual([]);
    expect(e.search("nimic de gasit")).toEqual([]);
  });

  it("turns a quad into its bounding box", () => {
    expect(quadBox([10, 20, 50, 20, 10, 30, 50, 30])).toEqual({ x: 10, y: 20, w: 40, h: 10 });
  });
});

/** A PDF with a text field, a checkbox, a dropdown and a read-only field, made with pdf-lib. */
async function formPdf(): Promise<Uint8Array> {
  const doc = await LibDoc.create();
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  form.createTextField("nume").addToPage(page, { x: 100, y: 700, width: 200, height: 24 });
  form.createCheckBox("acord").addToPage(page, { x: 100, y: 650, width: 16, height: 16 });
  const dd = form.createDropdown("oras");
  dd.addOptions(["Iași", "Cluj", "București"]);
  dd.addToPage(page, { x: 100, y: 600, width: 150, height: 22 });
  const ro = form.createTextField("cod");
  ro.setText("RO-1");
  ro.addToPage(page, { x: 100, y: 550, width: 100, height: 22 });
  ro.enableReadOnly();
  return doc.save();
}

describe("forms", () => {
  it("lists the fields of a page in page space", async () => {
    const e = await open(formPdf());
    expect(e.hasForm()).toBe(true);
    expect((await open(sample())).hasForm()).toBe(false);
    const f = e.fields(0);
    const byName = Object.fromEntries(f.map((x) => [x.name, x]));
    expect(byName.nume.type).toBe("text");
    expect(byName.acord.type).toBe("checkbox");
    expect(byName.acord.on).toBe(false);
    expect(byName.oras.type).toBe("choice");
    expect(byName.oras.options).toEqual(["Iași", "Cluj", "București"]);
    expect(byName.cod.readOnly).toBe(true);
    // pdf-lib's y = 700 from the bottom → 842 - 700 - 24 = 118 from the top
    expect(Math.round(byName.nume.box.y)).toBe(118);
    expect(Math.round(byName.nume.box.x)).toBe(100);
  });

  it("fills text, checkbox and choice values that survive saving", async () => {
    const e = await open(formPdf());
    const idx = (name: string) => e.fields(0).find((x) => x.name === name)!.index;
    await e.setField(0, idx("nume"), "Ana Popescu-Șerban");
    await e.setField(0, idx("acord"), true);
    await e.setField(0, idx("oras"), "Cluj");
    await expect(e.setField(0, idx("cod"), "X")).rejects.toThrow("error.field");
    const again = await reopen(e);
    const byName = Object.fromEntries(again.fields(0).map((x) => [x.name, x]));
    expect(byName.nume.value).toBe("Ana Popescu-Șerban");
    expect(byName.acord.on).toBe(true);
    expect(byName.oras.value).toBe("Cluj");
    // the value is drawn (appearance stream): the field's area now has dark text pixels
    const dark = async (en: Engine) => {
      const r = await en.render(0, 1);
      let n = 0;
      for (let y = 120; y < 140; y++) for (let x = 102; x < 298; x++) if (r.pixels[(y * r.width + x) * 4] < 100) n++;
      return n;
    };
    expect(await dark(again)).toBeGreaterThan(await dark(await open(formPdf())) + 50);
    // and unticking works
    await again.setField(0, idx("acord"), false);
    expect(again.fields(0).find((x) => x.name === "acord")!.on).toBe(false);
  });
});

describe("certificate signing, end to end", () => {
  it("signs an edited, exported document (table + note + text) and the signature covers the final file", async () => {
    const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = "0b";
    const now = new Date();
    cert.validity.notBefore = new Date(now.getTime() - 86400_000);
    cert.validity.notAfter = new Date(now.getTime() + 86400_000 * 30);
    cert.setSubject([{ name: "commonName", value: "Ana Test" }]);
    cert.setIssuer([{ name: "commonName", value: "Ana Test" }]);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    const p12 = Uint8Array.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], "pw", { algorithm: "3des" })).getBytes(), (c) => c.charCodeAt(0));

    // what the app does: bake on a copy (export), then sign the exported bytes
    const e = await open(sample());
    const copy = await reopen(e);
    await copy.bake([
      { id: "a", page: 0, kind: "text", at: { x: 72, y: 200 }, text: "Semnat electronic", size: 12, color: "#1a1a1a", bold: true },
      { ...newTable({ x: 72, y: 260, w: 200, h: 40 }, 2, 2, 9, "#1a1a1a"), id: "t", page: 0 },
      { id: "n", page: 0, kind: "note", at: { x: 500, y: 60 }, text: "ok", color: "#e5a50a" },
    ]);
    const exported = await copy.save();
    const c = readCertificate(p12, "pw");
    const signed = await signPdf(exported, c, { visible: { page: 0, rect: [300, 100, 520, 160] } });
    const [sig] = signatureInfo(signed);
    expect(sig.byteRange[0]).toBe(0);
    expect(sig.byteRange[2] + sig.byteRange[3]).toBe(signed.length);
    const reopened = await open(signed);
    expect(reopened.text(0)).toContain("Semnat electronic");
    // the signature field is there, as a widget of the first page
    expect(reopened.fields(0).some((f) => f.type === "signature")).toBe(true);
  }, 30_000);
});
