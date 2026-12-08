import { describe, expect, it } from 'vitest';
import {
  AUTO_VERSION_INTERVAL_MS,
  autoVersionsToPrune,
  MAX_VERSION_LABEL_LENGTH,
  needsAutoVersion,
  normaliseVersionLabel,
  parseVersionReply,
  parseVersionRequest,
  type VersionRecord,
} from './versions.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 100 * DAY;

function version(id: string, createdAt: number, kind: 'auto' | 'named' = 'auto', hash = id) {
  return {
    id: `version-${id}`,
    kind,
    label: kind === 'named' ? id : null,
    createdAt,
    stateHash: hash,
  } satisfies VersionRecord;
}

describe('needsAutoVersion', () => {
  it('saves the first one, then once per interval while people edit', () => {
    expect(needsAutoVersion([], 'h1', NOW, false)).toBe(true);
    const saved = [version('aaa1', NOW)];
    expect(needsAutoVersion(saved, 'h2', NOW + AUTO_VERSION_INTERVAL_MS - 1, false)).toBe(false);
    expect(needsAutoVersion(saved, 'h2', NOW + AUTO_VERSION_INTERVAL_MS, false)).toBe(true);
  });

  it('saves when everyone has left, unless nothing changed', () => {
    const saved = [version('aaa1', NOW, 'auto', 'same')];
    expect(needsAutoVersion(saved, 'other', NOW + 1, true)).toBe(true);
    expect(needsAutoVersion(saved, 'same', NOW + DAY, true)).toBe(false);
    expect(needsAutoVersion(saved, 'same', NOW + DAY, false)).toBe(false);
  });

  it('counts a named version as the newest state, but times from the last automatic one', () => {
    const saved = [version('aaa1', NOW), version('nnn1', NOW + 5, 'named', 'named-hash')];
    expect(needsAutoVersion(saved, 'named-hash', NOW + DAY, true)).toBe(false);
    expect(needsAutoVersion(saved, 'h2', NOW + AUTO_VERSION_INTERVAL_MS, false)).toBe(true);
  });
});

describe('autoVersionsToPrune', () => {
  it('keeps the newest of each hour for a day, of each day for 30 days, and named ones always', () => {
    const versions = [
      version('newest', NOW - 1_000),
      version('same-hr', NOW - 2_000), // same hour as the newest
      version('hour-02', NOW - 2 * HOUR - 10),
      version('hour-02b', NOW - 2 * HOUR - 20),
      version('day-0003', NOW - 3 * DAY - 10),
      version('day-0003b', NOW - 3 * DAY - 20),
      version('day-0040', NOW - 40 * DAY),
      version('named-40', NOW - 40 * DAY, 'named'),
    ];
    expect(autoVersionsToPrune(versions, NOW).sort()).toEqual(
      ['version-same-hr', 'version-hour-02b', 'version-day-0003b', 'version-day-0040'].sort(),
    );
  });

  it('never removes the only automatic version, however old', () => {
    expect(autoVersionsToPrune([version('old1', NOW - 400 * DAY)], NOW)).toEqual([]);
  });
});

describe('normaliseVersionLabel', () => {
  it('trims, caps and refuses empty names', () => {
    expect(normaliseVersionLabel('  Before the launch ')).toBe('Before the launch');
    expect(normaliseVersionLabel('   ')).toBeNull();
    expect(normaliseVersionLabel('x'.repeat(200))).toHaveLength(MAX_VERSION_LABEL_LENGTH);
  });
});

describe('version messages', () => {
  it('parses requests and replies, and nothing else', () => {
    expect(parseVersionRequest('{"t":"versions/list","req":"r1"}')).toEqual({
      t: 'versions/list',
      req: 'r1',
    });
    expect(parseVersionRequest('{"t":"versions/get","req":"r1","id":"../etc"}')).toBeNull();
    expect(parseVersionRequest('not json')).toBeNull();
    expect(parseVersionRequest('{"t":"something-else"}')).toBeNull();
    expect(parseVersionReply('{"t":"versions/changed"}')).toEqual({ t: 'versions/changed' });
    expect(
      parseVersionReply(
        JSON.stringify({
          t: 'versions/list',
          req: 'r1',
          versions: [{ id: 'version-a', kind: 'auto', label: null, createdAt: 5 }],
        }),
      ),
    ).not.toBeNull();
    expect(parseVersionReply('{"t":"versions/error","req":"r1","error":"boom"}')).toBeNull();
  });
});
