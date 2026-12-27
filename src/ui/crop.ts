/**
 * The geometry of the photo editor (crop and rotate a picture before it goes on a page). The crop is kept in
 * fractions (0–1) of the picture as currently rotated, so turning the picture keeps a sensible crop. Pure.
 */
export type Crop = { x: number; y: number; w: number; h: number };
export type Handle = "nw" | "ne" | "sw" | "se" | "move";
export type Turn = 0 | 90 | 180 | 270;

export const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };
const MIN = 0.06;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Moves a corner (or the whole frame) by dx, dy (fractions); the frame stays inside and never gets too small. */
export function dragCrop(c: Crop, handle: Handle, dx: number, dy: number): Crop {
  if (handle === "move") return { ...c, x: clamp(c.x + dx, 0, 1 - c.w), y: clamp(c.y + dy, 0, 1 - c.h) };
  let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h;
  if (handle === "nw" || handle === "sw") x0 = clamp(x0 + dx, 0, x1 - MIN);
  else x1 = clamp(x1 + dx, x0 + MIN, 1);
  if (handle === "nw" || handle === "ne") y0 = clamp(y0 + dy, 0, y1 - MIN);
  else y1 = clamp(y1 + dy, y0 + MIN, 1);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The crop after turning the picture a quarter clockwise (what was on the left is now on top). */
export function turnCrop(c: Crop): Crop {
  return { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w };
}

export const nextTurn = (t: Turn): Turn => (((t + 90) % 360) as Turn);

/** Size of the picture once turned. */
export function turned(w: number, h: number, t: Turn) {
  return t === 90 || t === 270 ? { w: h, h: w } : { w, h };
}

/**
 * The output picture: the crop of the turned picture, at most `maxSide` pixels on its long edge (a phone photo is
 * 12+ megapixels; a page needs far less), never upscaled.
 */
export function outputSize(w: number, h: number, t: Turn, c: Crop, maxSide = 2400) {
  const r = turned(w, h, t);
  const cw = r.w * c.w, ch = r.h * c.h;
  const k = Math.min(1, maxSide / Math.max(cw, ch));
  return { w: Math.max(1, Math.round(cw * k)), h: Math.max(1, Math.round(ch * k)), scale: k };
}
