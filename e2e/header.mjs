// The site bar on /unlocked/ and /unlocked/pdf/: links, language switch, one line on a phone. node e2e/header.mjs <URL of /unlocked/>
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
let base = process.argv[2];
let server;
if (base === "dist") {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ttf": "font/ttf", ".woff2": "font/woff2", ".webp": "image/webp", ".json": "application/json", ".wasm": "application/wasm" };
  server = createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, "http://x").pathname); let f = join("dist", p.slice("/unlocked/".length)); try { if (statSync(f).isDirectory()) f = join(f, "index.html"); res.writeHead(200, { "Content-Type": types[extname(f)] ?? "application/octet-stream" }).end(readFileSync(f)); } catch { res.writeHead(404).end(); } });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}/unlocked/`;
}
const b = await chromium.launch({ channel: "chrome", headless: true });
let fail = 0;
const ok = (c, m) => { console.log(c ? "OK  " : "FAIL", m); if (!c) fail++; };
for (const [w, mobile] of [[1440, false], [390, true], [360, true]]) {
  for (const path of ["", "pdf/"]) {
    const c = await b.newContext({ viewport: { width: w, height: 800 }, isMobile: mobile, hasTouch: mobile });
    const p = await c.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(base + path + "?v=" + Date.now());
    await p.waitForSelector(".mg-bar");
    await p.waitForTimeout(800);
    const tag = `${w} /unlocked/${path}`;
    ok(await p.locator(".mg-logo").getAttribute("href") === "https://www.mindgearsoftware.com/", `${tag}: logo → mindgearsoftware.com`);
    ok((await p.locator(".mg-section").getAttribute("href")).endsWith("/unlocked/"), `${tag}: Unlocked → /unlocked/`);
    ok(await p.locator(".home-link").count() === 0, `${tag}: no pill`);
    const h = await p.locator(".mg-bar").evaluate((el) => el.getBoundingClientRect().height);
    const one = await p.locator(".mg-bar").evaluate((el) => {
      const kids = [el.querySelector(".mg-brand"), el.querySelector(".mg-langs")].map((k) => k.getBoundingClientRect());
      return kids.every((r) => r.top >= 0 && r.bottom <= 64 && r.right <= window.innerWidth) && document.documentElement.scrollWidth <= window.innerWidth;
    });
    ok(h === 64 && one, `${tag}: one line, 64px, nothing past the edge`);
    const imgs = await p.locator(".mg-bar img").evaluateAll((l) => l.every((i) => i.complete && i.naturalWidth > 0));
    ok(imgs, `${tag}: emblem and word loaded`);
    await p.locator(".mg-langs summary").click();
    await p.locator('.mg-langs button[data-lang="ro"]').click();
    await p.waitForTimeout(300);
    ok((await p.locator(".mg-langs summary").innerText()).trim() === "RO" && await p.evaluate(() => document.documentElement.lang) === "ro", `${tag}: switches to RO`);
    await p.locator(".mg-langs summary").click();
    await p.locator('.mg-langs button[data-lang="en"]').click();
    await p.waitForTimeout(300);
    ok((await p.locator(".mg-langs summary").innerText()).trim() === "EN", `${tag}: back to EN`);
    ok(!errs.length, `${tag}: no page errors ${errs.join(" | ")}`);
    await c.close();
  }
}
await b.close();
server?.close();
console.log(fail ? `${fail} FAIL` : "all OK");
process.exit(fail ? 1 : 0);
