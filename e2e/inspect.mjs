// Prints what a PDF contains (text per page, annotations, form fields, signatures): node e2e/inspect.mjs <file.pdf>
import { readFileSync } from "node:fs";
import { inspect } from "./pdfread.mjs";
console.log(JSON.stringify(await inspect(readFileSync(process.argv[2])), null, 1));
