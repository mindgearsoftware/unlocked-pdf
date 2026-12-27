// The first page of a PDF as a PNG, at 1.25×: node e2e/render-check.mjs <in.pdf> <out.png>
import { readFileSync, writeFileSync } from "node:fs";
import { render } from "./pdfread.mjs";
const [src, out] = process.argv.slice(2);
writeFileSync(out, (await render(readFileSync(src), 0, 1.25)).png);
