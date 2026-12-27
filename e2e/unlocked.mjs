// The published site, checked in Chrome (headless): the hub and the editor on desktop and phone, then a real edit:
// a PDF made here is opened, a code on page 1 redacted with the eraser, page 1 rotated, page 3 deleted, the result
// downloaded and read back with PDF.js and byte by byte.
// node e2e/unlocked.mjs <site URL | dist> <folder pentru capturi> <unde se scrie PDF-ul de probă> [sufix capturi]
// "dist" serves the local build under /unlocked/, as the server does.
import { chromium } from "playwright";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { raw, texts } from "./pdfread.mjs";
import { createServer } from "node:http";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

const [target, shots, samplePath, suffix = ""] = process.argv.slice(2);
const shotPath = (name) => `${shots}/${name}${suffix}.png`;
let server;
let SITE = target;
if (target === "dist") {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".svg": "image/svg+xml",
    ".png": "image/png", ".webp": "image/webp", ".ttf": "font/ttf", ".woff2": "font/woff2", ".woff": "font/woff", ".webmanifest": "application/manifest+json", ".gz": "application/gzip" };
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (!path.startsWith("/unlocked/")) { res.writeHead(404).end(); return; }
    let file = join("dist", path.slice("/unlocked/".length));
    try { if (statSync(file).isDirectory()) file = join(file, "index.html"); res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  SITE = `http://127.0.0.1:${server.address().port}/unlocked/`;
}

// the test document: three pages, each with its number written on it; page 1 also has a code to redact
const SECRET = "4471-XQ", BEFORE = "Cod secret ", AFTER = " ramane doar restul";
const doc = await PDFDocument.create();
const ctx = doc.context;
const helv = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
for (let i = 1; i <= 3; i++) {
  const p = doc.addPage([595, 842]);
  p.node.set(PDFName.of("Resources"), ctx.obj({ Font: { Helv: helv } }));
  const extra = i === 1 ? `\nBT /Helv 14 Tf 72 600 Td (${BEFORE}${SECRET}${AFTER}) Tj ET` : "";
  p.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(`BT /Helv 30 Tf 72 740 Td (Pagina de proba ${i}) Tj ET${extra}`)));
}
writeFileSync(samplePath, await doc.save());
const metrics = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
const secretFrom = 72 + metrics.widthOfTextAtSize(BEFORE, 14), secretTo = secretFrom + metrics.widthOfTextAtSize(SECRET, 14);

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--renderer-process-limit=2"] });
const errors = [];
const watch = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
};
const results = [];
const ok = (what, pass, detail = "") => { results.push(`${pass ? "OK  " : "FAIL"} ${what}${detail ? ` (${detail})` : ""}`); };

// desktop
const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
let page = await desk.newPage();
watch(page);
await page.goto(SITE + "?v=" + Date.now());
await page.waitForTimeout(2800);
await page.screenshot({ path: shotPath("hub-desktop-1440"), fullPage: true });
ok("hub: gallery card", await page.locator(".card").count() === 1);
ok("hub: three plans", await page.locator(".plan").count() === 3);
await page.locator(".card").first().click();
await page.waitForURL(/\/unlocked\/pdf\/$/);
await page.waitForTimeout(1200);
await page.screenshot({ path: shotPath("editor-desktop-1440"), fullPage: true });
const sw = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope ?? "");
ok("service worker scope", sw.endsWith("/unlocked/"), sw || "none");

await page.setInputFiles('input[accept="application/pdf,.pdf"] >> nth=0', samplePath);
await page.waitForSelector('[data-page="2"] canvas', { timeout: 30000 });
await page.waitForTimeout(800);

// real redaction: the eraser over the code (page space: y from the top, the line's middle at 842 - 600 - 5)
await page.locator('[data-page="0"]').scrollIntoViewIfNeeded();
const box0 = await page.locator('[data-page="0"] svg').boundingBox();
const at = (x, y) => ({ x: box0.x + (x / 595) * box0.width, y: box0.y + (y / 842) * box0.height });
await page.keyboard.press("e");
let q = at(secretFrom + 9, 237); // the eraser is 18 points wide: its edge stays inside the code
await page.mouse.move(q.x, q.y);
await page.mouse.down();
for (let x = secretFrom + 9; x <= secretTo - 9; x += 4) { q = at(x, 237); await page.mouse.move(q.x, q.y); await page.waitForTimeout(15); }
await page.mouse.up();
await page.waitForTimeout(1500);
await page.locator('[data-page="0"]').screenshot({ path: shotPath("editor-redactare") });
await page.keyboard.press("v");

page.on("dialog", (d) => d.accept());
await page.getByTitle("Rotate right").first().click();
await page.waitForTimeout(800);
await page.getByTitle("Delete page").nth(2).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: shotPath("editor-desktop-1440-document") });
const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download PDF/ }).click()]);
const out = `${samplePath}.export.pdf`;
await dl.saveAs(out);
const outBytes = readFileSync(out);
const back = await PDFDocument.load(outBytes);
const n = back.getPageCount();
const pageTexts = await texts(outBytes);
const text = (i) => pageTexts[i] ?? "";
const rot = back.getPage(0).getRotation().angle;
ok("export: 2 pages", n === 2, `${n}`);
ok("export: page 1 rotated 90", rot === 90, `${rot}`);
ok("export: page 3 gone", n === 2 && text(0).includes("proba 1") && text(1).includes("proba 2") && !text(1).includes("proba 3"));
const squash = (t) => t.replace(/\s+/g, "");
ok("redaction: code gone from the text", !squash(pageTexts.join("")).includes(squash(SECRET)) && !squash(pageTexts.join("")).includes("4471"));
ok("redaction: code gone from the file's bytes", !raw(outBytes).includes("4471") && !raw(outBytes).includes("XQ"));
ok("redaction: the rest of the line stays", squash(text(0)).includes(squash("Cod secret")) && squash(text(0)).includes(squash(AFTER)), text(0).replace(/\s+/g, " ").slice(0, 120));

// the donation offer after the download: its text, the link (new tab), then closed with Esc; the third close
// (or a click on the link) keeps it away for 30 days
const nudge = page.locator(".nudge");
await nudge.waitFor({ timeout: 5000 }).catch(() => {});
ok("donation offer shown after download", await nudge.count() === 1);
ok("donation offer text", (await nudge.innerText().catch(() => "")).includes("Your file is ready. Thank you for your trust. Every euro helps keep the server running."));
const link = nudge.getByRole("link", { name: "Support with a donation" });
const href = await link.getAttribute("href").catch(() => null);
ok("donation link", Boolean(href && /^https:\/\/liberapay\.com\//.test(href) && (await link.getAttribute("target")) === "_blank"), href ?? "none");
ok("'Maybe later' button", await nudge.getByRole("button", { name: "Maybe later" }).count() === 1);
await page.waitForTimeout(500);
await page.screenshot({ path: shotPath("editor-desktop-1440-donatie") });
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
ok("donation offer closes with Esc", await nudge.count() === 0);
for (let i = 0; i < 2; i++) {
  await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download PDF/ }).click()]);
  await nudge.waitFor({ timeout: 5000 });
  await nudge.getByRole("button", { name: "Maybe later" }).click();
}
await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download PDF/ }).click()]);
await page.waitForTimeout(1500);
ok("after 3 closes: quiet", await nudge.count() === 0);
const memo = JSON.parse(await page.evaluate(() => localStorage.getItem("unlocked.nudge") ?? "{}"));
const days = (memo.until - Date.now()) / 86400000;
ok("quiet for 30 days (localStorage)", days > 29.9 && days <= 30, days.toFixed(2));

// phone
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page = await phone.newPage();
watch(page);
await page.goto(SITE + "?v=" + Date.now());
await page.waitForTimeout(2800);
await page.screenshot({ path: shotPath("hub-phone-390"), fullPage: true });
await page.goto(SITE + "pdf/?v=" + Date.now());
await page.waitForTimeout(1500);
await page.screenshot({ path: shotPath("editor-phone-390"), fullPage: true });

ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server?.close();
console.log(results.join("\n"));
process.exitCode = results.some((r) => r.startsWith("FAIL")) ? 1 : 0;
