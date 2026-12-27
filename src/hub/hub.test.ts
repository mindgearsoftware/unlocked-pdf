import { describe, expect, it } from "vitest";
import { HUB_LANGS, TAGLINE, TOOLS } from "../config";
import { hubPage } from "./page";
import { GEARS, pose } from "./press";
import { ht } from "./texts";

describe("hub languages", () => {
  it("the tagline and every tool text exist in every language", () => {
    const texts = [TAGLINE, ...TOOLS.flatMap((t) => [t.name, t.desc, t.cta, ...t.tags, ...t.features])];
    for (const l of HUB_LANGS) for (const x of texts) expect(x[l.id]?.trim(), l.id).toBeTruthy();
  });

  it("each plate is in its own language, links to every language and its press opens the editor in that language", () => {
    for (const l of HUB_LANGS) {
      const html = hubPage(l.id, "/unlocked/", true);
      expect(html).toContain(`<p class="sub">${TAGLINE[l.id]}</p>`);
      expect(ht(l.id, "hub.title")).toContain(TAGLINE[l.id]);
      for (const o of HUB_LANGS) expect(html).toContain(`href="/unlocked/${o.path}" hreflang="${o.id}"`);
      expect(html).toContain(`hreflang="${l.id}" lang="${l.id}" data-lang="${l.id}" aria-current="page"`);
      expect(html).toContain(`<a class="go" href="/unlocked/${l.path}pdf/"`);
      for (const o of HUB_LANGS) if (o.id !== l.id) expect(html).not.toContain(`href="/unlocked/${o.path}pdf/"`);
      expect(html).toContain(">" + ht(l.id, "hub.paid") + "</text>");
      expect(html).not.toContain("{pdf}");
      for (const k of ["A", "B", "C", "D", "E", "F", "G"]) expect(html).toContain(`<b>${k}.</b>`);
    }
    expect(ht("ro", "hub.paid")).toBe("ACHITAT");
    expect(ht("en", "hub.paid")).toBe("PAID");
  });

  it("meshing wheels turn at the ratio of their teeth, and the sheet rests until the crank turns", () => {
    expect(pose(0).sheet).toBe("translate(0.00 0)");
    expect(pose(28).sheet).not.toBe(pose(0).sheet);
    expect(GEARS.D.z * GEARS.D.ratio).toBeCloseTo(-GEARS.P.z * GEARS.P.ratio);
    expect(GEARS.P.z * GEARS.P.ratio).toBeCloseTo(-GEARS.B.z * GEARS.B.ratio);
    expect(GEARS.B.z * GEARS.B.ratio).toBeCloseTo(-GEARS.C.z * GEARS.C.ratio);
  });
});
