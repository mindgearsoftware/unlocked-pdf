// Drives the Android app's WebView from the PC (debug builds only): `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`
// first, then: node e2e/webview.mjs "<js expression>"   — prints the result as JSON.
import { chromium } from "playwright";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9333");
const pages = browser.contexts().flatMap((c) => c.pages());
const page = pages.find((p) => p.url().startsWith("https://localhost")) ?? pages[0];
const expr = process.argv[2] ?? "document.title";
try {
  const out = await page.evaluate(`(async () => { ${expr.includes("return") ? expr : `return (${expr});`} })()`);
  console.log(JSON.stringify(out, null, 1));
} catch (e) {
  console.log("ERROR", e.message);
}
await browser.close().catch(() => {});
process.exit(0);
