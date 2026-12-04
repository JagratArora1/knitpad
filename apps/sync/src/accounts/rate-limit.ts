/**
 * Fixed-window rate limits in memory (one sync instance, ARCHITECTURE open question 6). Keys are
 * like `sign-in:email:<address>` or `sign-in:ip:<address>`; each counts hits per window.
 */
export interface RateLimiter {
  /** Counts a hit. Returns 0 if it is allowed, otherwise the seconds until the window resets. */
  hit(key: string, limit: number, windowMs: number): number;
}

/** Keys kept at most; past this, expired windows are dropped, then the oldest. */
const MAX_KEYS = 50_000;

export function createRateLimiter(now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, { count: number; resetAt: number }>();

  function trim(at: number): void {
    for (const [key, window] of windows) if (window.resetAt <= at) windows.delete(key);
    // Still full (many distinct addresses at once): drop the oldest windows first.
    for (const key of windows.keys()) {
      if (windows.size < MAX_KEYS) break;
      windows.delete(key);
    }
  }

  return {
    hit(key, limit, windowMs) {
      const at = now();
      let window = windows.get(key);
      if (window === undefined || window.resetAt <= at) {
        if (windows.size >= MAX_KEYS) trim(at);
        window = { count: 0, resetAt: at + windowMs };
        windows.delete(key);
        windows.set(key, window);
      }
      window.count += 1;
      return window.count <= limit ? 0 : Math.max(1, Math.ceil((window.resetAt - at) / 1000));
    },
  };
}
