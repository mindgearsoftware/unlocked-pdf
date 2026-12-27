/**
 * For the tests (Node): the engine's fonts from public/, PDF.js's data files from node_modules and public/, and small
 * helpers to read a PDF back (text with PDF.js, every stream decompressed) without the engine under test.
 */
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { configurePdfjs, openPdfjs } from "./pdfjs";
import type { Fonts } from "./engine";

configurePdfjs(async (kind, file) => {
  const path = kind === "cmap" ? `node_modules/pdfjs-dist/cmaps/${file}`
    : kind === "wasm" ? `node_modules/pdfjs-dist/wasm/${file}`
    : file.startsWith("Liberation") ? `public/fonts/liberation/${file}` : `node_modules/pdfjs-dist/standard_fonts/${file}`;
  return new Uint8Array(readFileSync(path));
});

export const fonts: Fonts = {
  regular: new Uint8Array(readFileSync("public/fonts/NotoSans-Regular.ttf")),
  bold: new Uint8Array(readFileSync("public/fonts/NotoSans-Bold.ttf")),
  liberation: async (file) => new Uint8Array(readFileSync(`public/fonts/liberation/${file}`)),
};

export const liberation = (file: string) => new Uint8Array(readFileSync(`public/fonts/liberation/${file}`));

/** The text of every page as PDF.js extracts it (one string per page, items joined with spaces). */
export async function pdfjsText(bytes: Uint8Array): Promise<string[]> {
  const doc = await openPdfjs(bytes);
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    out.push(tc.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  await doc.loadingTask.destroy();
  return out;
}

/** The whole file with every Flate stream inflated in place, as Latin-1 text: to look for leftovers byte by byte. */
export function rawText(bytes: Uint8Array): string {
  const src = Buffer.from(bytes);
  const parts: string[] = [src.toString("latin1")];
  let at = 0;
  for (;;) {
    const s = src.indexOf("stream", at);
    if (s < 0) break;
    let start = s + 6;
    if (src[start] === 13) start++;
    if (src[start] === 10) start++;
    const e = src.indexOf("endstream", start);
    if (e < 0) break;
    try { parts.push(inflateSync(src.subarray(start, e)).toString("latin1")); } catch { /* not Flate, or not a stream */ }
    at = e + 9;
  }
  return parts.join("\n");
}

/** Every hex string <....> of a text as bytes too, and UTF-16BE strings decoded: text hidden in hex is found as well. */
export function decodedStrings(raw: string): string {
  const out: string[] = [];
  for (const m of raw.matchAll(/<([0-9A-Fa-f\s]{2,})>/g)) {
    const h = m[1].replace(/\s+/g, "");
    let s = "";
    for (let i = 0; i + 1 < h.length; i += 2) s += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
    out.push(s);
    if (s.startsWith("\u00fe\u00ff")) {
      let u = "";
      for (let i = 2; i + 1 < s.length; i += 2) u += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
      out.push(u);
    }
  }
  return out.join("\n");
}
