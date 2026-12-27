/** Snapping while moving an object: its edges and centre stick to the page centre and to other objects' edges. */
import type { Overlay, PageInfo } from "../engine/types";
import { moved } from "../store";
import { bboxOf } from "./overlays";

export type Guides = { x: number[]; y: number[] };

function best(mine: number[], targets: number[], tol: number): { shift: number; at: number } | null {
  let out: { shift: number; at: number } | null = null;
  for (const m of mine) for (const t of targets) {
    const d = t - m;
    if (Math.abs(d) <= tol && (!out || Math.abs(d) < Math.abs(out.shift))) out = { shift: d, at: t };
  }
  return out;
}

export function snapDelta(o: Overlay, dx: number, dy: number, others: Overlay[], page: PageInfo, tol: number) {
  const b = bboxOf(moved(o, dx, dy));
  const xs = [page.width / 2], ys = [page.height / 2];
  for (const x of others) {
    const ob = bboxOf(x);
    xs.push(ob.x, ob.x + ob.w / 2, ob.x + ob.w);
    ys.push(ob.y, ob.y + ob.h / 2, ob.y + ob.h);
  }
  const sx = best([b.x, b.x + b.w / 2, b.x + b.w], xs, tol);
  const sy = best([b.y, b.y + b.h / 2, b.y + b.h], ys, tol);
  return {
    dx: dx + (sx?.shift ?? 0),
    dy: dy + (sy?.shift ?? 0),
    guides: { x: sx ? [sx.at] : [], y: sy ? [sy.at] : [] } as Guides,
  };
}
