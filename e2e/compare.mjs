// What the editor showed vs what was exported: a screenshot of page 1 in the editor and the downloaded PDF drawn by
// PDF.js at the same scale, compared pixel by pixel. Prints how many pixels differ, where (in 50 px bands), and
// writes a picture of the differences. node e2e/compare.mjs <editor.png> <exported.pdf> <scale> <diff.png>
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { readFileSync, writeFileSync } from "node:fs";
import { render } from "./pdfread.mjs";

const [shot, pdf, scale, out] = process.argv.slice(2);
const img = await loadImage(readFileSync(shot));
const a = createCanvas(img.width, img.height);
a.getContext("2d").drawImage(img, 0, 0);
const A = a.getContext("2d").getImageData(0, 0, img.width, img.height);
const B = await render(readFileSync(pdf), 0, Number(scale));
const w = Math.min(A.width, B.width), h = Math.min(A.height, B.height);
const d = createCanvas(w, h), dc = d.getContext("2d"), D = dc.createImageData(w, h);
let differ = 0, inked = 0;
const bands = new Map();
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = (y * A.width + x) * 4, j = (y * B.width + x) * 4, k = (y * w + x) * 4;
  const delta = Math.max(Math.abs(A.data[i] - B.pixels[j]), Math.abs(A.data[i + 1] - B.pixels[j + 1]), Math.abs(A.data[i + 2] - B.pixels[j + 2]));
  if (B.pixels[j] + B.pixels[j + 1] + B.pixels[j + 2] < 600) inked++;
  const off = delta > 64;
  if (off) { differ++; bands.set(Math.floor(y / 50) * 50, (bands.get(Math.floor(y / 50) * 50) ?? 0) + 1); }
  D.data[k] = off ? 255 : 255 - (255 - B.pixels[j]) / 4; D.data[k + 1] = off ? 0 : 255 - (255 - B.pixels[j + 1]) / 4; D.data[k + 2] = off ? 0 : 255 - (255 - B.pixels[j + 2]) / 4; D.data[k + 3] = 255;
}
dc.putImageData(D, 0, 0);
// where the ink sits in each band with differences, in both pictures: a shift shows here, a rasterising difference does not
const centre = (data, width, y0) => {
  let n = 0, sx = 0, sy = 0;
  for (let y = y0; y < Math.min(h, y0 + 50); y++) for (let x = 0; x < w; x++) {
    const i = (y * width + x) * 4, v = 765 - data[i] - data[i + 1] - data[i + 2];
    if (v > 0) { n += v; sx += v * x; sy += v * y; }
  }
  return n ? [+(sx / n).toFixed(2), +(sy / n).toFixed(2)] : null;
};
const centres = Object.fromEntries([...bands.keys()].sort((p, q) => p - q).map((y0) => [y0, { editor: centre(A.data, A.width, y0), pdf: centre(B.pixels, B.width, y0) }]));
writeFileSync(out, d.toBuffer("image/png"));
console.log(JSON.stringify({ size: [w, h], sizes: { editor: [A.width, A.height], pdf: [B.width, B.height] }, inked, differ, share_of_ink: +(differ / Math.max(1, inked)).toFixed(4), bands: Object.fromEntries([...bands].sort((p, q) => q[1] - p[1]).slice(0, 8)), centres }));
