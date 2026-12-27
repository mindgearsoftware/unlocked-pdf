import { describe, expect, it } from "vitest";
import { nudgeClosed, nudgeDonated, nudgeDue } from "./nudge";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const DAY = 86_400_000;
const URL = "https://liberapay.com/x/donate";

describe("donation offer after a download", () => {
  it("shows every time until closed 3 times, then 30 days of quiet", () => {
    const s = memory();
    const t0 = 1_000_000_000_000;
    expect(nudgeDue(t0, s, false, URL)).toBe(true);
    nudgeClosed(t0, s);
    expect(nudgeDue(t0, s, false, URL)).toBe(true);
    nudgeClosed(t0, s);
    expect(nudgeDue(t0, s, false, URL)).toBe(true);
    nudgeClosed(t0, s);
    expect(nudgeDue(t0 + 29 * DAY, s, false, URL)).toBe(false);
    expect(nudgeDue(t0 + 30 * DAY, s, false, URL)).toBe(true);
  });

  it("a click on the donation keeps it away for 30 days", () => {
    const s = memory();
    nudgeDonated(0, s);
    expect(nudgeDue(DAY, s, false, URL)).toBe(false);
    expect(nudgeDue(30 * DAY, s, false, URL)).toBe(true);
  });

  it("never in the Android app, never without a donation link", () => {
    expect(nudgeDue(0, memory(), true, URL)).toBe(false);
    expect(nudgeDue(0, memory(), false, "")).toBe(false);
  });
});
