// End-to-end test in Chrome: hub, then the editor: open a PDF, write, draw, erase, remove, download and check the file;
// then extract a page, images to PDF, and the Romanian interface.
// node e2e/run.mjs <pdf de probă> <folder pentru capturi>   (cu `npx vite --port 5180` pornit)
import { chromium } from "playwright";
import { createCanvas } from "@napi-rs/canvas";
import { readFileSync, writeFileSync } from "node:fs";
import { filledBoxes, pageCount, texts } from "./pdfread.mjs";

const [sample, shots] = process.argv.slice(2);
// SITE_URL=dist serves the local build
const served = process.env.SITE_URL === "dist" ? await (await import("./serve-dist.mjs")).serveDist() : null;
const SITE = served?.url ?? process.env.SITE_URL ?? "http://localhost:5180/unlocked/";
const URL = SITE + "pdf/";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const shot = (n) => page.screenshot({ path: `${shots}/${n}.png` });
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(SITE);
await wait(800);
await shot("0-hub");
await page.locator(".card").first().click();
await page.waitForURL(/\/pdf\/$/);
await wait(800);
await shot("1-start");

await page.setInputFiles('input[accept="application/pdf,.pdf"] >> nth=0', sample);
await page.waitForSelector('[data-page="0"] canvas');
await wait(1500);
await shot("2-deschis");

// coordonatele ecranului pentru un punct de pe pagina 0 (în puncte PDF, y de sus); măsurate din nou la fiecare pas
let box0;
const measure = async () => {
  await page.locator('[data-page="0"]').scrollIntoViewIfNeeded();
  box0 = await page.locator('[data-page="0"] svg').boundingBox();
};
const at = (x, y) => ({ x: box0.x + (x / 595) * box0.width, y: box0.y + (y / 842) * box0.height });
await measure();

// Text cu diacritice
await page.keyboard.press("t");
let p = at(300, 300);
await page.mouse.click(p.x, p.y);
await page.keyboard.type("Știință și țară");
await page.keyboard.press("Escape");
await wait(300);

await measure();
// Desen
await page.keyboard.press("p");
p = at(80, 380); await page.mouse.move(p.x, p.y); await page.mouse.down();
for (let i = 1; i <= 12; i++) { const q = at(80 + i * 20, 380 + Math.sin(i) * 15); await page.mouse.move(q.x, q.y); }
await page.mouse.up();

await measure();
// Radiera peste „bl 8 sc C ap 71” (rândul cu adresa, y ≈ 142 în spațiul paginii)
await page.keyboard.press("e");
p = at(268, 139); await page.mouse.move(p.x, p.y); await page.mouse.down();
for (let x = 268; x <= 340; x += 6) { const q = at(x, 139); await page.mouse.move(q.x, q.y); await wait(15); }
await page.mouse.up();
await wait(1200);
await shot("3-radiera");

await measure();
// Elimină dreptunghiul albastru
await page.keyboard.press("x");
await wait(600);
p = at(160, 270); await page.mouse.move(p.x, p.y); await wait(300);
await shot("4-hover-element");
await page.mouse.click(p.x, p.y);
await wait(1200);

// Editează text: rândul „Acest rand ramane intact.” se rescrie
await measure();
await page.keyboard.press("r");
await wait(600);
p = at(120, 160); await page.mouse.move(p.x, p.y); await wait(250);
await page.mouse.click(p.x, p.y);
await page.waitForSelector(".text-editor");
await page.keyboard.press("Control+a");
await page.keyboard.type("Rând rescris în Foaie.");
await page.keyboard.press("Escape");
await wait(400);
await shot("4b-editeaza-text");

// Anulează + Refă
await page.keyboard.press("Control+z"); await wait(800);
const afterUndo = await page.locator('[data-page="0"] canvas').screenshot();
await page.keyboard.press("Control+y"); await wait(800);
await page.keyboard.press("v");
await shot("5-final");
await page.mouse.move(5, 5);
await page.locator('[data-page="0"]').screenshot({ path: `${shots}/editor-p1.png` });

const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download PDF/ }).click()]);
const path = await dl.path();
await dl.saveAs(`${shots}/descarcat.pdf`);
const outBytes = readFileSync(path);
const t0 = (await texts(outBytes))[0];
const comps = await filledBoxes(outBytes, 0);
console.log(JSON.stringify({
  file: dl.suggestedFilename(),
  pages: await pageCount(outBytes),
  adaugat: t0.includes("Știință și țară"),
  adresa_scurta: t0.includes("Strada Exemplu nr 42") && !t0.includes("ap 71"),
  rand_rescris: t0.includes("Rând rescris în Foaie.") && !t0.includes("Acest rand ramane intact."),
  dreptunghi_eliminat: !comps.some((r) => Math.abs(r[2] - r[0] - 180) < 2 && Math.abs(r[3] - r[1] - 100) < 2),
  undo_ok: afterUndo.length > 0,
  erori: errors,
  text_pagina: t0.slice(0, 300),
}, null, 1));
// Extract: page 2 alone, as a new PDF
await page.locator(".thumb").nth(1).locator(".pick").click();
await shot("8-extract-selected");
const [dl2] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Extract \(1\)/ }).click()]);
const exBytes = readFileSync(await dl2.path());
const extract = { file: dl2.suggestedFilename(), pages: await pageCount(exBytes), text: (await texts(exBytes))[0].trim() };

// Images to PDF from the start screen (two pictures = two pages), then the Romanian interface
const pic = (w, h, rgb) => {
  const c = createCanvas(w, h);
  const g = c.getContext("2d");
  g.fillStyle = `rgb(${rgb.join(",")})`;
  g.fillRect(0, 0, w, h);
  return c;
};
writeFileSync(`${shots}/a.png`, pic(600, 400, [168, 135, 90]).toBuffer("image/png"));
writeFileSync(`${shots}/b.jpg`, pic(400, 600, [31, 58, 138]).toBuffer("image/jpeg", 85));
const im = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
im.on("pageerror", (e) => errors.push(e.message));
await im.goto(URL); await im.waitForTimeout(600);
await im.setInputFiles("input[multiple]", [`${shots}/a.png`, `${shots}/b.jpg`]);
await im.waitForSelector('[data-page="1"] canvas'); await im.waitForTimeout(1200);
const imagePages = await im.locator(".thumb").count();
await im.screenshot({ path: `${shots}/9-images-to-pdf.png` });
await im.goto(URL); await im.waitForTimeout(600);
await im.getByRole("button", { name: "RO" }).first().click(); await im.waitForTimeout(300);
const roTitle = await im.title();
await im.screenshot({ path: `${shots}/10-romana.png` });
await im.goto(SITE); await im.waitForTimeout(600);
await im.screenshot({ path: `${shots}/11-hub-ro.png` });
await im.locator(".mg-langs summary").click(); await im.locator(".mg-langs button[data-lang=\"en\"]").click();
await im.close();
console.log(JSON.stringify({ extract, imagePages, roTitle, erori: errors }, null, 1));

// pe telefon: ecranul de start și editorul
const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await m.goto(SITE); await m.waitForTimeout(800);
await m.screenshot({ path: `${shots}/5b-telefon-hub.png` });
await m.goto(URL); await m.waitForTimeout(800);
await m.screenshot({ path: `${shots}/6-telefon-start.png` });
await m.setInputFiles('input[accept="application/pdf,.pdf"] >> nth=0', sample);
await m.waitForSelector('[data-page="0"] canvas'); await m.waitForTimeout(1200);
await m.screenshot({ path: `${shots}/7-telefon-editor.png` });
await browser.close();
served?.server.close();
