// Editing a line in Chrome keeps its font: a PDF with an embedded subset (Liberation Serif Bold Italic, CID) is
// opened, a line is opened with "Edit text"; the box must use the PDF's own font (a FontFace from the file) at the
// line's size and place. Retyping the same words must look the same as before; a changed line is downloaded and its
// font read back. node e2e/fontedit.mjs <site URL | dist> <folder pentru capturi>
import fontkit from "@pdf-lib/fontkit";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { chromium } from "playwright";
import { PDFDocument, rgb } from "pdf-lib";
import { readFileSync, writeFileSync } from "node:fs";
import { raw, texts } from "./pdfread.mjs";
import { serveDist } from "./serve-dist.mjs";

const [target, shots] = process.argv.slice(2);
const served = target === "dist" ? await serveDist() : null;
const SITE = served?.url ?? target;
const LINE = "Pretul final este 100 lei azi";

const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const font = await doc.embedFont(readFileSync("public/fonts/liberation/LiberationSerif-BoldItalic.ttf"), { subset: true });
const p = doc.addPage([595, 842]);
p.drawText(LINE, { x: 72, y: 700, size: 18, font, color: rgb(0.6, 0.1, 0.1) });
p.drawText("Alt rand, neatins", { x: 72, y: 660, size: 12, font });
const sample = `${shots}/font-original.pdf`;
writeFileSync(sample, await doc.save());

const results = [];
const ok = (what, pass, detail = "") => results.push(`${pass ? "OK  " : "FAIL"} ${what}${detail ? ` (${detail})` : ""}`);
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--renderer-process-limit=2"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.goto(SITE + "pdf/?v=" + Date.now());
await page.waitForTimeout(800);
await page.setInputFiles('input[accept="application/pdf,.pdf"] >> nth=0', sample);
await page.waitForSelector('[data-page="0"] canvas');
await page.waitForTimeout(1500);
const pageEl = page.locator('[data-page="0"]');
await page.mouse.move(5, 5);
const before = await pageEl.screenshot({ path: `${shots}/font-1-inainte.png` });
const box = await page.locator('[data-page="0"] svg').boundingBox();
const at = (x, y) => ({ x: box.x + (x / 595) * box.width, y: box.y + (y / 842) * box.height });
const zoom = box.width / 595;

// open the line with "Edit text" and retype the same words
await page.keyboard.press("r");
await page.waitForTimeout(500);
let q = at(120, 842 - 700 - 5);
await page.mouse.move(q.x, q.y);
await page.waitForTimeout(250);
await page.mouse.click(q.x, q.y);
await page.waitForSelector(".text-editor");
await page.waitForTimeout(600);
const css = await page.$eval(".text-editor", (t) => {
  const s = getComputedStyle(t);
  return { family: s.fontFamily, size: parseFloat(s.fontSize), weight: s.fontWeight, style: s.fontStyle, color: s.color };
});
const loaded = await page.evaluate((fam) => document.fonts.check(`italic 700 18px ${fam}`), css.family.split(",")[0]);
ok("box uses the PDF's own font", /^"?FoaieO-/.test(css.family) && loaded, css.family);
ok("box at the line's size", Math.abs(css.size - 18 * zoom) < 0.05, `${css.size} px for ${(18 * zoom).toFixed(2)}`);
ok("box bold italic, in the line's colour", css.weight === "700" && css.style === "italic" && css.color === "rgb(153, 26, 26)", `${css.weight} ${css.style} ${css.color}`);
await page.keyboard.press("Control+a");
await page.keyboard.type(LINE);
await page.keyboard.press("Escape");
await page.waitForTimeout(800);
await page.keyboard.press("v");
await page.mouse.move(5, 5);
await page.waitForTimeout(300);
const same = await pageEl.screenshot({ path: `${shots}/font-2-acelasi-text.png` });

// the line's band, compared before / after (what the editor shows: the page plus the box drawn over it)
const decode = async (png) => { const i = await loadImage(png); const c = createCanvas(i.width, i.height); c.getContext("2d").drawImage(i, 0, 0); return c.getContext("2d").getImageData(0, 0, i.width, i.height); };
const A = await decode(before), B = await decode(same);
// browser text and PDF.js paths are antialiased differently, so single pixels differ at the edges of the letters;
// what must match is where the ink is: its extent, its centre and its amount
const y0 = Math.floor((842 - 700 - 20) * zoom), y1 = Math.ceil((842 - 700 + 8) * zoom);
const measure = (img) => {
  let n = 0, sx = 0, sy = 0, minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
  for (let y = y0; y < y1; y++) for (let x = 0; x < img.width; x++) {
    const i = (y * img.width + x) * 4, v = 765 - img.data[i] - img.data[i + 1] - img.data[i + 2];
    if (v <= 0) continue;
    n += v; sx += v * x; sy += v * y;
    if (v > 255) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  }
  return { cx: sx / n, cy: sy / n, ink: n / 255, minX, maxX, minY, maxY };
};
const ma = measure(A), mb = measure(B);
const shift = Math.hypot(ma.cx - mb.cx, ma.cy - mb.cy);
const sameExtent = Math.abs(ma.minX - mb.minX) <= 1 && Math.abs(ma.maxX - mb.maxX) <= 1 && Math.abs(ma.minY - mb.minY) <= 1 && Math.abs(ma.maxY - mb.maxY) <= 1;
const inkRatio = mb.ink / ma.ink;
ok("same words look the same in the editor", shift < 0.5 && sameExtent && Math.abs(inkRatio - 1) < 0.1,
  `centre moved ${shift.toFixed(2)} px, extent ${ma.minX}-${ma.maxX}/${ma.minY}-${ma.maxY} vs ${mb.minX}-${mb.maxX}/${mb.minY}-${mb.maxY}, ink ×${inkRatio.toFixed(3)}`);

// now a changed line, with letters the subset does not have, downloaded and read back
await page.keyboard.press("r");
await page.waitForTimeout(500);
q = at(120, 842 - 700 - 5);
await page.mouse.move(q.x, q.y);
await page.waitForTimeout(250);
await page.mouse.click(q.x, q.y);
await page.waitForSelector(".text-editor").catch(() => {});
const reopened = await page.$(".text-editor");
if (reopened) {
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Prețul final este 250 lei, în ș");
  await page.keyboard.press("Escape");
} else {
  // the edited line is an object now: a double click opens it again
  await page.keyboard.press("v");
  await page.mouse.dblclick(q.x, q.y);
  await page.waitForSelector(".text-editor");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Prețul final este 250 lei, în ș");
  await page.keyboard.press("Escape");
}
await page.waitForTimeout(600);
await page.keyboard.press("v");
await page.mouse.move(5, 5);
await pageEl.screenshot({ path: `${shots}/font-3-text-schimbat.png` });
const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download PDF/ }).click()]);
const out = readFileSync(await dl.path());
writeFileSync(`${shots}/font-exportat.pdf`, out);
const t = (await texts(out))[0].replace(/\s+/g, "");
ok("export: the new text reads back", t.includes("Prețulfinaleste250lei,înș") && t.includes("Altrand,neatins"), t.slice(0, 80));
const baseFonts = (b) => [...new Set(Array.from(raw(b).matchAll(/\/BaseFont\s*\/([^\s/<>[\]()]+)/g), (m) => m[1]))];
const original = baseFonts(readFileSync(sample)), bases = baseFonts(out);
ok("export: written with the original font object", original.every((b) => bases.includes(b)), `original ${original.join(", ")}; export ${bases.join(", ")}`);
ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
served?.server.close();
console.log(results.join("\n"));
process.exitCode = results.some((r) => r.startsWith("FAIL")) ? 1 : 0;
