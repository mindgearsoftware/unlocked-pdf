// Captures of the editor start page on desktop (1440) and phone (390): node e2e/shots.mjs <URL of /unlocked/pdf/ | dist> <folder> <suffix>
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
let [url, dir, tag] = process.argv.slice(2);
let server;
if (url === "dist") { const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ttf": "font/ttf", ".woff2": "font/woff2", ".woff": "font/woff", ".wasm": "application/wasm", ".mjs": "text/javascript", ".webp": "image/webp" };
  server = createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, "http://x").pathname); let f = join("dist", p.slice("/unlocked/".length)); try { if (statSync(f).isDirectory()) f = join(f, "index.html"); res.writeHead(200, { "Content-Type": types[extname(f)] ?? "application/octet-stream" }).end(readFileSync(f)); } catch { res.writeHead(404).end(); } });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok)); url = `http://127.0.0.1:${server.address().port}/unlocked/pdf/`; }
const b = await chromium.launch({ channel: "chrome", headless: true });
const pages = [["editor-gol", url], ["hub", url.replace(/pdf\/$/, "")]];
for (const [w,h,n,m] of [[1440,900,"desktop-1440",false],[390,844,"phone-390",true]]) for (const [what, u] of pages) { const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: m ? 2 : 1, isMobile: m, hasTouch: m }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.goto(u + "?v=" + Date.now()); await p.waitForTimeout(3500); await p.screenshot({ path: dir + "/" + what + "-" + n + "-" + tag + ".png", fullPage: true }); if (!m && what === "editor-gol") { await p.locator(".drop").evaluate((el) => el.classList.add("over")); await p.waitForTimeout(500); await p.locator(".drop").screenshot({ path: dir + "/editor-gol-drag-" + tag + ".png" }); } console.log(n, errs.join(" | ") || "fara erori"); await c.close(); }
await b.close(); server?.close();
