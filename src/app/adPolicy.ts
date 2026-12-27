/**
 * When full-screen ads may show. AdMob policy: interstitials only at natural breaks (after a save, a signature, a
 * merge), never on launch, never while the person is working, and not too often; App Open ads only when the person
 * comes back to the app after a real absence, never when coming back from our own file picker, camera, purchase or
 * consent screen. Pure and clock-driven, so it is tested in Node.
 */
export type AdCaps = {
  /** minimum time between two full-screen ads of any kind */
  gapMs: number;
  /** no interstitial in the first minutes after launch */
  startGraceMs: number;
  /** at most this many interstitials per rolling hour */
  perHour: number;
  /** App Open: the app must have been in the background at least this long */
  minAwayMs: number;
  /** App Open: minimum time between two of them */
  appOpenGapMs: number;
};

export const DEFAULT_CAPS: AdCaps = {
  gapMs: 3 * 60_000,
  startGraceMs: 2 * 60_000,
  perHour: 6,
  minAwayMs: 30_000,
  appOpenGapMs: 5 * 60_000,
};

/** What the editor is doing right now: any of these blocks a full-screen ad. */
export type Activity = { adFree: boolean; editing: boolean; busy: boolean; dialog: boolean; gesture: boolean };

export class AdPolicy {
  private shown: number[] = [];
  private lastAny = -Infinity;
  private lastAppOpen = -Infinity;
  private hiddenAt: number | null = null;
  private external = false;

  constructor(private startedAt: number, private caps: AdCaps = DEFAULT_CAPS) {}

  private busy(a: Activity) { return a.adFree || a.editing || a.busy || a.dialog || a.gesture; }

  /** After a finished action (save, export, sign, merge, extract): may an interstitial show now? */
  canInterstitial(now: number, a: Activity): boolean {
    if (this.busy(a)) return false;
    if (now - this.startedAt < this.caps.startGraceMs) return false;
    if (now - this.lastAny < this.caps.gapMs) return false;
    return this.shown.filter((t) => now - t < 3_600_000).length < this.caps.perHour;
  }

  /** We are about to leave the app ourselves (file picker, camera, Play purchase, consent form, an ad). */
  leavingForOwnScreen() { this.external = true; }

  hidden(now: number) { this.hiddenAt = now; }

  /** The app is visible again: may an App Open ad show? Consumes the "own screen" flag either way. */
  visible(now: number, a: Activity): boolean {
    const away = this.hiddenAt === null ? 0 : now - this.hiddenAt;
    const own = this.external;
    this.hiddenAt = null;
    this.external = false;
    if (own || this.busy(a)) return false;
    if (away < this.caps.minAwayMs) return false;
    if (now - this.lastAppOpen < this.caps.appOpenGapMs) return false;
    return now - this.lastAny >= this.caps.gapMs / 3;
  }

  interstitialShown(now: number) { this.shown.push(now); this.lastAny = now; }
  appOpenShown(now: number) { this.lastAppOpen = now; this.lastAny = now; }
}
