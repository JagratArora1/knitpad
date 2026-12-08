import { describe, expect, it } from 'vitest';
import { createMessageRateLimit } from './message-rate-limit.ts';

function clock() {
  let at = 0;
  return { now: () => at, advance: (ms: number) => (at += ms) };
}

describe('message rate limit', () => {
  it('allows a burst, then the refill rate, per socket', () => {
    const time = clock();
    const limit = createMessageRateLimit({ perSecond: 10, burst: 5, now: time.now });
    for (let i = 0; i < 5; i++) expect(limit.take('a')).toBe(true);
    expect(limit.take('a')).toBe(false);
    // Another socket has its own bucket.
    expect(limit.take('b')).toBe(true);
    // 10 a second: one token every 100 ms.
    time.advance(99);
    expect(limit.take('a')).toBe(false);
    time.advance(1);
    expect(limit.take('a')).toBe(true);
    expect(limit.take('a')).toBe(false);
  });

  it('refills no further than the burst', () => {
    const time = clock();
    const limit = createMessageRateLimit({ perSecond: 10, burst: 3, now: time.now });
    limit.take('a');
    time.advance(60_000);
    for (let i = 0; i < 3; i++) expect(limit.take('a')).toBe(true);
    expect(limit.take('a')).toBe(false);
  });

  it('keeps a steady sender under the rate going indefinitely', () => {
    const time = clock();
    const limit = createMessageRateLimit({ perSecond: 100, burst: 10, now: time.now });
    for (let i = 0; i < 10_000; i++) {
      expect(limit.take('typist')).toBe(true);
      time.advance(11); // about 91 messages a second
    }
  });

  it('forgets sockets whose buckets have refilled', () => {
    const time = clock();
    const limit = createMessageRateLimit({ perSecond: 10, burst: 5, now: time.now });
    limit.take('a');
    limit.take('b');
    expect(limit.size()).toBe(2);
    time.advance(60_000);
    limit.take('c');
    expect(limit.size()).toBe(1);
  });
});
