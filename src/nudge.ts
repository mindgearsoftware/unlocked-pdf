/**
 * The donation offer shown after a download on the website. It never blocks anything: the file is already saved.
 * After a click on "donate", or after it was closed 3 times, it stays away for 30 days (localStorage, no cookie).
 */
import { DONATE_URL, IS_APP } from "./config";

const KEY = "unlocked.nudge";
export const QUIET_DAYS = 30;
export const CLOSES_BEFORE_QUIET = 3;
const DAY = 86_400_000;

type Memo = { until: number; closes: number };
type Store = Pick<Storage, "getItem" | "setItem">;

const store = (): Store | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

function read(s: Store | null): Memo {
  try {
    const m = JSON.parse(s?.getItem(KEY) ?? "") as Partial<Memo>;
    return { until: Number(m.until) || 0, closes: Number(m.closes) || 0 };
  } catch {
    return { until: 0, closes: 0 };
  }
}

function write(s: Store | null, m: Memo) {
  try { s?.setItem(KEY, JSON.stringify(m)); } catch { /* private mode: it just shows again */ }
}

/** Whether to offer a donation after this download. */
export function nudgeDue(now = Date.now(), s: Store | null = store(), app = IS_APP, url = DONATE_URL): boolean {
  if (app || !url) return false;
  return now >= read(s).until;
}

/** The donation link was clicked: quiet for 30 days. */
export function nudgeDonated(now = Date.now(), s: Store | null = store()) {
  write(s, { until: now + QUIET_DAYS * DAY, closes: 0 });
}

/** Closed ("Maybe later", Esc, the ×): the third time, quiet for 30 days. */
export function nudgeClosed(now = Date.now(), s: Store | null = store()) {
  const m = read(s);
  const closes = m.closes + 1;
  write(s, closes >= CLOSES_BEFORE_QUIET ? { until: now + QUIET_DAYS * DAY, closes: 0 } : { until: m.until, closes });
}
