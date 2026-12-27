/**
 * The document press on the hub's plate: its gear train and how every moving part sits for a given turn of the crank.
 * Pure geometry, shared by the page (which draws the press at rest) and the page script (which turns it).
 * The crank turns the drive wheel D, which turns the pinion P on the top roller, then the wheel B on the bottom
 * roller and the numbering wheel C; the top roller moves the sheet by its radius times its angle.
 */
const M = 4;
const TAU = Math.PI * 2;
const ROLLER = 22;
const ARM = 78;

export type GearId = "D" | "P" | "B" | "C";
type Gear = { z: number; x: number; y: number; fill: string; phase: number; ratio: number };

/** A gear outline of `z` teeth of module M, centred on 0,0. */
export function gearPath(z: number): string {
  const rp = (M * z) / 2, tip = rp + 3.2, root = rp - 3.6, step = TAU / z, pts: string[] = [];
  const at = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
  for (let i = 0; i < z; i++) { const a = i * step; pts.push(at(root, a), at(tip, a + step * 0.12), at(tip, a + step * 0.38), at(root, a + step * 0.5)); }
  return `M${pts.join("L")}Z`;
}

const P0 = { x: 650, y: 336 }, B0 = { x: 650, y: 384 };
const rad = (d: number) => (d * Math.PI) / 180;
export const GEARS: Record<GearId, Gear> = {
  D: { z: 24, x: P0.x + 72 * Math.cos(rad(220)), y: P0.y + 72 * Math.sin(rad(220)), fill: "#d8b267", phase: 0, ratio: 1 },
  P: { z: 12, x: P0.x, y: P0.y, fill: "#c49a52", phase: 0, ratio: -2 },
  B: { z: 12, x: B0.x, y: B0.y, fill: "#c49a52", phase: 0, ratio: 2 },
  C: { z: 10, x: B0.x + 44 * Math.cos(rad(40)), y: B0.y + 44 * Math.sin(rad(40)), fill: "#d8b267", phase: 0, ratio: -2.4 },
};

/** The phase of gear B (zB teeth) so that a gap of it meets a tooth of gear A (phase rA, zA teeth) on the line at angle phi. */
function meshPhase(rA: number, zA: number, phi: number, zB: number) {
  const sA = TAU / zA, k = Math.round((phi - rA - 0.25 * sA) / sA), a = rA + 0.25 * sA + k * sA - phi;
  return phi + Math.PI - (a * zA) / zB - 0.75 * (TAU / zB);
}
const ang = (g: Gear, h: Gear) => Math.atan2(h.y - g.y, h.x - g.x);
{
  const { D, P, B, C } = GEARS;
  const phi = ang(D, P);
  D.phase = phi - (0.25 * TAU) / 24;
  P.phase = meshPhase(D.phase, 24, phi, 12);
  B.phase = meshPhase(P.phase, 12, ang(P, B), 12);
  C.phase = meshPhase(B.phase, 12, ang(B, C), 10);
}

export type Pose = { rot: Record<GearId, string>; handle: string; knob: [string, string]; sheet: string };

/** Where everything is after the crank has turned `deg` degrees. */
export function pose(deg: number): Pose {
  const th = rad(deg);
  const rot = {} as Record<GearId, string>;
  for (const id of Object.keys(GEARS) as GearId[]) {
    const g = GEARS[id];
    rot[id] = `rotate(${(((g.phase + g.ratio * th) * 180) / Math.PI).toFixed(3)})`;
  }
  const a = GEARS.D.phase + th - rad(100), ex = ARM * Math.cos(a), ey = ARM * Math.sin(a), hx = ex - 24, hy = ey + 14;
  const f = (n: number) => n.toFixed(1);
  return {
    rot,
    handle: `M${f(ex - 3)} ${f(ey - 5)}L${f(hx - 3)} ${f(hy - 5)}L${f(hx + 3)} ${f(hy + 5)}L${f(ex + 3)} ${f(ey + 5)}Z`,
    knob: [f(hx), f(hy)],
    sheet: `translate(${(ROLLER * 2 * th).toFixed(2)} 0)`,
  };
}

/** The gear train at rest, as SVG. */
export function gearsSvg(): string {
  const p = pose(0);
  const f = (n: number) => n.toFixed(1);
  return (Object.keys(GEARS) as GearId[]).map((id) => {
    const g = GEARS[id], rp = (M * g.z) / 2;
    let inner = `<path d="${gearPath(g.z)}" fill="${g.fill}"/>`;
    let outside = "";
    if (id === "D") {
      inner += `<circle r="${rp - 9}" fill="none" stroke-width="1"/>`;
      for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6; inner += `<path d="M${f(9 * Math.cos(a))} ${f(9 * Math.sin(a))}L${f((rp - 9) * Math.cos(a))} ${f((rp - 9) * Math.sin(a))}" stroke-width="4.5"/>`; }
      inner += `<g transform="rotate(-100)"><path d="M0 -5L78 -3.5L78 3.5L0 5Z" fill="#b98f45"/><circle cx="78" cy="0" r="5" fill="#b98f45"/></g>`;
      inner += `<circle r="10" fill="#b98f45"/>`;
      outside = `<path class="handle" d="${p.handle}" fill="#b07c47" stroke-width="1.3"/><ellipse class="knob" cx="${p.knob[0]}" cy="${p.knob[1]}" rx="7" ry="5" fill="#c99a62" stroke-width="1.3"/>`;
    } else {
      inner += `<circle r="${rp - 7}" fill="none" stroke-width=".8" opacity=".7"/>`;
      if (id === "C") for (let i = 0; i < 10; i++) { const a = (i * TAU) / 10; inner += `<path d="M${f(8 * Math.cos(a))} ${f(8 * Math.sin(a))}L${f(12 * Math.cos(a))} ${f(12 * Math.sin(a))}" stroke-width=".8"/>`; }
      inner += `<circle r="5.5" fill="#8d9295"/><path d="M-5 0h10" stroke-width="1.4"/>`;
    }
    return `<g id="g${id}" transform="translate(${g.x.toFixed(2)} ${g.y.toFixed(2)})"><g class="rot" transform="${p.rot[id]}">${inner}</g>${outside}</g>`;
  }).join("");
}

/** The grain of the bench, drawn once. */
export function grainPath(): string {
  let d = "";
  for (let i = 0; i < 70; i++) {
    const y0 = 204 + i * 12.1, amp = 2 + ((i * 7) % 5), fq = 0.004 + (i % 7) * 0.0007, ph = i * 1.7;
    d += `M18 ${y0.toFixed(1)}`;
    for (let x = 18; x <= 1342; x += 24) d += `L${x} ${(y0 + amp * Math.sin(x * fq + ph) + 1.5 * Math.sin(x * 0.03 + i)).toFixed(1)}`;
  }
  return d;
}
