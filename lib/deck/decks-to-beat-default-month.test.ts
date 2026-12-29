import { describe, it, expect } from 'vitest';
import { monthWindow, resolveDecksToBeatDefault } from './decks-to-beat-default-month';

// Decks to Beat opens on the RECENT window — the current month and the two
// before it — whenever any format has a featured deck in it. It only reverts
// to one earlier month when the whole window is empty across ALL formats — the
// active format tab having no decks yet is not a reason to leave the window.
describe('resolveDecksToBeatDefault', () => {
  const now = { year: 2026, month: 8 };

  it('shows the recent window when the latest featured month (any format) is inside it', () => {
    expect(resolveDecksToBeatDefault({ year: 2026, month: 8 }, now)).toEqual({ mode: 'recent' });
    expect(resolveDecksToBeatDefault({ year: 2026, month: 7 }, now)).toEqual({ mode: 'recent' });
    expect(resolveDecksToBeatDefault({ year: 2026, month: 6 }, now)).toEqual({ mode: 'recent' });
  });

  it('reverts to the latest featured month when the whole window is empty', () => {
    expect(resolveDecksToBeatDefault({ year: 2026, month: 5 }, now)).toEqual({ mode: 'month', year: 2026, month: 5 });
    expect(resolveDecksToBeatDefault({ year: 2025, month: 11 }, now)).toEqual({ mode: 'month', year: 2025, month: 11 });
  });

  it('shows the recent window when no featured decks exist at all', () => {
    expect(resolveDecksToBeatDefault(null, now)).toEqual({ mode: 'recent' });
  });

  it('never jumps forward: a future-dated featured deck keeps the recent window', () => {
    expect(resolveDecksToBeatDefault({ year: 2026, month: 9 }, now)).toEqual({ mode: 'recent' });
    expect(resolveDecksToBeatDefault({ year: 2027, month: 1 }, now)).toEqual({ mode: 'recent' });
  });

  it('counts the window across a year boundary (Nov 2025 is inside the window of Jan 2026)', () => {
    const january = { year: 2026, month: 1 };
    expect(resolveDecksToBeatDefault({ year: 2025, month: 11 }, january)).toEqual({ mode: 'recent' });
    expect(resolveDecksToBeatDefault({ year: 2025, month: 10 }, january)).toEqual({ mode: 'month', year: 2025, month: 10 });
  });
});

describe('monthWindow', () => {
  it('covers the end month and the months before it, as [dateFrom, dateTo)', () => {
    expect(monthWindow({ year: 2026, month: 8 }, 3)).toEqual({
      start: { year: 2026, month: 6 },
      dateFrom: '2026-06-01',
      dateTo: '2026-09-01',
    });
  });

  it('is one calendar month when months is 1', () => {
    expect(monthWindow({ year: 2026, month: 8 }, 1)).toEqual({
      start: { year: 2026, month: 8 },
      dateFrom: '2026-08-01',
      dateTo: '2026-09-01',
    });
  });

  it('crosses year boundaries at both ends', () => {
    expect(monthWindow({ year: 2026, month: 1 }, 3)).toEqual({
      start: { year: 2025, month: 11 },
      dateFrom: '2025-11-01',
      dateTo: '2026-02-01',
    });
    expect(monthWindow({ year: 2026, month: 12 }, 3).dateTo).toBe('2027-01-01');
  });
});
