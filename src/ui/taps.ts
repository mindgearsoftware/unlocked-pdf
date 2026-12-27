/**
 * Double tap on touch screens. The WebView does not reliably send `dblclick` for two taps (and the page disables the
 * browser's own double-tap zoom), so the editor recognises it from pointer-downs: two taps close in time and place.
 */
export type Tap = { x: number; y: number; t: number; key: string };

export class TapTracker {
  private last: Tap | null = null;
  constructor(private maxMs = 400, private maxPx = 28) {}

  /** Records a tap; true when it completes a double tap on the same target (`key`). */
  tap(p: Tap): boolean {
    const l = this.last;
    const double = Boolean(l && l.key === p.key && p.t - l.t <= this.maxMs && Math.hypot(p.x - l.x, p.y - l.y) <= this.maxPx);
    // a third tap starts a new pair instead of counting as another double tap
    this.last = double ? null : p;
    return double;
  }

  reset() { this.last = null; }
}
