/**
 * A message rate limit per WebSocket (M7, D60): a token bucket that refills at `perSecond` tokens a
 * second up to `burst`; each message a socket sends takes one token. One socket carries every
 * document a browser has open, so the limit is per socket, not per document.
 *
 * A socket over its limit is closed (server.ts). Nothing is lost: the client reconnects after its
 * backoff and the Yjs sync handshake sends whatever the server lacks.
 */
export interface MessageRateLimit {
  /** Counts one message from `socketId`. False when the socket is over its limit. */
  take(socketId: string): boolean;
  /** Sockets with a partly used bucket, for tests. */
  size(): number;
}

export interface MessageRateLimitOptions {
  readonly perSecond: number;
  readonly burst: number;
  readonly now?: () => number;
}

/** How often full buckets are dropped (a full bucket and no bucket are the same). */
const SWEEP_EVERY_MS = 60_000;

export function createMessageRateLimit(options: MessageRateLimitOptions): MessageRateLimit {
  const { perSecond, burst } = options;
  const now = options.now ?? (() => performance.now());
  const buckets = new Map<string, { tokens: number; at: number }>();
  let lastSweep = now();

  const tokensAt = (bucket: { tokens: number; at: number }, at: number): number =>
    Math.min(burst, bucket.tokens + ((at - bucket.at) / 1000) * perSecond);

  function sweep(at: number): void {
    lastSweep = at;
    for (const [socketId, bucket] of buckets) {
      if (tokensAt(bucket, at) >= burst) buckets.delete(socketId);
    }
  }

  return {
    take(socketId) {
      const at = now();
      if (at - lastSweep >= SWEEP_EVERY_MS) sweep(at);
      const bucket = buckets.get(socketId);
      const tokens = bucket === undefined ? burst : tokensAt(bucket, at);
      if (tokens < 1) {
        buckets.set(socketId, { tokens, at });
        return false;
      }
      buckets.set(socketId, { tokens: tokens - 1, at });
      return true;
    },
    size() {
      return buckets.size;
    },
  };
}
