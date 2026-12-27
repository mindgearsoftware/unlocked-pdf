// Un PDF de probă pentru testele din browser: două rânduri, o linie, un dreptunghi, o a doua pagină.
import { PDFDocument, PDFName } from "pdf-lib";
import { writeFileSync } from "node:fs";
const doc = await PDFDocument.create();
const ctx = doc.context;
const helv = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
const page = (content) => {
  const p = doc.addPage([595, 842]);
  p.node.set(PDFName.of("Resources"), ctx.obj({ Font: { Helv: helv } }));
  p.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(content)));
};
page("BT /Helv 28 Tf 72 740 Td (Contract de proba) Tj ET\n" +
  "BT /Helv 12 Tf 72 700 Td (Adresa: Strada Exemplu nr 42 bl 8 sc C ap 71) Tj ET\n" +
  "BT /Helv 12 Tf 72 680 Td (Acest rand ramane intact.) Tj ET\n" +
  "0.66 0.53 0.35 RG 2 w 72 660 m 520 660 l S\n" +
  "0.1 0.4 0.9 rg 72 520 180 100 re f\n");
page("BT /Helv 20 Tf 72 740 Td (Pagina a doua) Tj ET");
writeFileSync(process.argv[2], await doc.save());
