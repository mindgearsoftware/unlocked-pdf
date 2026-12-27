// A richer sample for trying the app by hand: a contract with text to search, a form (text field, checkbox,
// dropdown) and a second page. node e2e/sample-rich.mjs <out.pdf>
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { writeFileSync } from "node:fs";

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);
const p1 = doc.addPage([595, 842]);
p1.drawText("Contract de prestari servicii", { x: 72, y: 760, size: 22, font: bold, color: rgb(0.1, 0.1, 0.1) });
const lines = [
  "Intre parti s-a incheiat prezentul contract, in doua exemplare.",
  "Prestatorul livreaza serviciile lunar, pe baza unui proces-verbal.",
  "Beneficiarul plateste factura in 15 zile de la primire.",
  "Contractul poate fi reziliat cu un preaviz de 30 de zile.",
];
lines.forEach((l, i) => p1.drawText(l, { x: 72, y: 720 - i * 20, size: 12, font }));
p1.drawText("Date beneficiar", { x: 72, y: 600, size: 14, font: bold });
p1.drawText("Nume:", { x: 72, y: 568, size: 12, font });
p1.drawText("Oras:", { x: 72, y: 528, size: 12, font });
p1.drawText("Sunt de acord cu termenii", { x: 100, y: 490, size: 12, font });
const form = doc.getForm();
form.createTextField("nume").addToPage(p1, { x: 130, y: 562, width: 260, height: 22 });
const oras = form.createDropdown("oras");
oras.addOptions(["Bucuresti", "Cluj-Napoca", "Iasi", "Timisoara"]);
oras.addToPage(p1, { x: 130, y: 522, width: 180, height: 22 });
form.createCheckBox("acord").addToPage(p1, { x: 72, y: 486, width: 16, height: 16 });
const p2 = doc.addPage([595, 842]);
p2.drawText("Anexa 1 la contract", { x: 72, y: 760, size: 20, font: bold });
p2.drawText("Lista serviciilor si tarifele se completeaza mai jos.", { x: 72, y: 725, size: 12, font });
writeFileSync(process.argv[2], await doc.save());
