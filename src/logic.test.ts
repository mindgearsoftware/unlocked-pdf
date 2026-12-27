import { describe, expect, it } from "vitest";
import { AdPolicy, type Activity } from "./app/adPolicy";
import { prune } from "./app/shelf";
import { DEFAULT_NUMBERS, numberLabel, pageNumbers } from "./numbering";
import { dragCrop, FULL, nextTurn, outputSize, turnCrop } from "./ui/crop";
import { TapTracker } from "./ui/taps";

const idle: Activity = { adFree: false, editing: false, busy: false, dialog: false, gesture: false };
const MIN = 60_000;

describe("ad frequency caps", () => {
  it("never shows an interstitial right after launch, then at most one every 3 minutes", () => {
    const p = new AdPolicy(0);
    expect(p.canInterstitial(30_000, idle)).toBe(false); // launch grace
    expect(p.canInterstitial(2 * MIN, idle)).toBe(true);
    p.interstitialShown(2 * MIN);
    expect(p.canInterstitial(4 * MIN, idle)).toBe(false);
    expect(p.canInterstitial(5 * MIN, idle)).toBe(true);
  });

  it("never interrupts work, and the subscriber sees nothing", () => {
    const p = new AdPolicy(0);
    for (const k of ["adFree", "editing", "busy", "dialog", "gesture"] as const) {
      expect(p.canInterstitial(10 * MIN, { ...idle, [k]: true })).toBe(false);
    }
  });

  it("caps interstitials per hour", () => {
    const p = new AdPolicy(0);
    let t = 2 * MIN;
    for (let i = 0; i < 6; i++) { expect(p.canInterstitial(t, idle)).toBe(true); p.interstitialShown(t); t += 3 * MIN; }
    expect(p.canInterstitial(t, idle)).toBe(false); // 6 within the hour
    expect(p.canInterstitial(2 * MIN + 61 * MIN, idle)).toBe(true); // the first one aged out
  });

  it("shows App Open only after a real absence, not after our own picker or camera", () => {
    const p = new AdPolicy(0);
    p.hidden(10 * MIN);
    expect(p.visible(10 * MIN + 5_000, idle)).toBe(false); // a quick switch
    p.leavingForOwnScreen();
    p.hidden(20 * MIN);
    expect(p.visible(22 * MIN, idle)).toBe(false); // back from the file picker
    p.hidden(30 * MIN);
    expect(p.visible(31 * MIN, idle)).toBe(true);
    p.appOpenShown(31 * MIN);
    p.hidden(32 * MIN);
    expect(p.visible(33 * MIN, idle)).toBe(false); // 5 minutes between App Open ads
    p.hidden(40 * MIN);
    expect(p.visible(41 * MIN, { ...idle, adFree: true })).toBe(false);
  });

  it("keeps App Open and interstitials apart", () => {
    const p = new AdPolicy(0);
    p.interstitialShown(10 * MIN);
    p.hidden(10 * MIN);
    expect(p.visible(10 * MIN + 40_000, idle)).toBe(false); // too soon after the interstitial
    p.appOpenShown(20 * MIN);
    expect(p.canInterstitial(21 * MIN, idle)).toBe(false);
  });
});

describe("page numbers", () => {
  const pages = [{ width: 600, height: 800 }, { width: 600, height: 800 }, { width: 800, height: 600 }];
  const words = { page: "Page {n}", pageOf: "Page {n} of {total}" };
  const measure = (s: string, size: number) => s.length * size * 0.5;

  it("formats the label", () => {
    expect(numberLabel("n", 3, 9, words)).toBe("3");
    expect(numberLabel("n-of", 3, 9, words)).toBe("3 / 9");
    expect(numberLabel("page-n-of", 3, 9, { page: "Pagina {n}", pageOf: "Pagina {n} din {total}" })).toBe("Pagina 3 din 9");
  });

  it("centres the numbers at the bottom of every page, landscape included", () => {
    const out = pageNumbers(pages, DEFAULT_NUMBERS, words, measure);
    expect(out.map((o) => o.body.text)).toEqual(["1", "2", "3"]);
    expect(out[0].body.at.x).toBe((600 - 5) / 2);
    expect(out[2].body.at.x).toBe((800 - 5) / 2);
    expect(out[2].body.at.y).toBeLessThan(600 - 20);
    expect(out[2].body.at.y).toBeGreaterThan(600 - 40);
  });

  it("skips a cover page, starts at a chosen number, aligns right and on top", () => {
    const out = pageNumbers(pages, { ...DEFAULT_NUMBERS, skipFirst: true, start: 5, format: "page-n-of", position: "top-right" }, words, measure);
    expect(out.map((o) => o.page)).toEqual([1, 2]);
    expect(out.map((o) => o.body.text)).toEqual(["Page 5 of 6", "Page 6 of 6"]);
    const w = measure("Page 5 of 6", 10);
    expect(out[0].body.at.x).toBe(600 - 28 - w);
    expect(out[0].body.at.y).toBeLessThan(28);
  });
});

describe("photo crop", () => {
  it("drags corners inside the picture and keeps a minimum size", () => {
    expect(dragCrop(FULL, "nw", 0.2, 0.1)).toEqual({ x: 0.2, y: 0.1, w: 0.8, h: 0.9 });
    const tiny = dragCrop(FULL, "se", -2, -2);
    expect(tiny.w).toBeCloseTo(0.06);
    expect(dragCrop({ x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, "move", 0.5, -1)).toEqual({ x: 0.6, y: 0, w: 0.4, h: 0.4 });
  });

  it("turns the crop with the picture and limits the output size", () => {
    const c = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    // four quarter turns are the identity
    let r = c;
    for (let i = 0; i < 4; i++) r = turnCrop(r);
    expect(r.x).toBeCloseTo(c.x); expect(r.y).toBeCloseTo(c.y); expect(r.w).toBeCloseTo(c.w); expect(r.h).toBeCloseTo(c.h);
    expect(turnCrop(c)).toEqual({ x: 1 - 0.2 - 0.4, y: 0.1, w: 0.4, h: 0.3 });
    expect(nextTurn(270)).toBe(0);
    expect(outputSize(4000, 3000, 90, FULL)).toEqual({ w: 1800, h: 2400, scale: 0.6 });
    expect(outputSize(800, 600, 0, { x: 0, y: 0, w: 0.5, h: 0.5 })).toEqual({ w: 400, h: 300, scale: 1 });
  });
});

describe("double tap", () => {
  it("needs two taps on the same target, close in time and space", () => {
    const t = new TapTracker();
    expect(t.tap({ x: 10, y: 10, t: 0, key: "a" })).toBe(false);
    expect(t.tap({ x: 14, y: 12, t: 200, key: "a" })).toBe(true);
    expect(t.tap({ x: 14, y: 12, t: 300, key: "a" })).toBe(false); // a third tap starts over
    expect(t.tap({ x: 14, y: 12, t: 900, key: "a" })).toBe(false); // too slow
    expect(t.tap({ x: 90, y: 12, t: 1000, key: "a" })).toBe(false); // too far
    expect(t.tap({ x: 90, y: 12, t: 1100, key: "b" })).toBe(false); // another target
  });
});

describe("recent documents", () => {
  it("drops the oldest beyond the count and size limits, and files that are too big", () => {
    const e = (id: string, at: number, size: number) => ({ id, name: id, size, pages: 1, thumb: "", at });
    const entries = [e("a", 1, 10), e("b", 2, 10), e("c", 3, 10), e("d", 4, 10), e("huge", 5, 1000)];
    expect(prune(entries, { count: 3, bytes: 100, single: 500 }).sort()).toEqual(["a", "huge"]);
    expect(prune(entries, { count: 10, bytes: 25, single: 500 }).sort()).toEqual(["a", "b", "huge"]);
  });
});
