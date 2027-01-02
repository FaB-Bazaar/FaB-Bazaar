/**
 * A tournament report's event details (date, location, optional store): what
 * the reader's page shows for them.
 */
import { describe, it, expect } from 'vitest';
import { formatEventDate, eventInfoView, cleanEventInfo } from './event-info';

describe('formatEventDate', () => {
  it('writes the day out, never shifted by a timezone', () => {
    expect(formatEventDate('2027-01-02')).toBe('January 2, 2027');
    expect(formatEventDate('2026-12-31')).toBe('December 31, 2026');
  });

  it('gives nothing for a missing or malformed date', () => {
    expect(formatEventDate('')).toBe('');
    expect(formatEventDate(undefined)).toBe('');
    expect(formatEventDate('02/01/2027')).toBe('');
    expect(formatEventDate('2027-13-40')).toBe('');
  });
});

describe('eventInfoView', () => {
  it('gives the date, the location and a store link', () => {
    expect(eventInfoView({ date: '2027-01-02', location: ' Atlanta, GA ', storeId: 'pJuCROlGZX', storeName: 'Giga-Bites Cafe' })).toEqual({
      date: 'January 2, 2027',
      location: 'Atlanta, GA',
      store: { name: 'Giga-Bites Cafe', href: '/stores/pJuCROlGZX' },
    });
  });

  it('shows a store name without a link when its id is missing or not an id', () => {
    expect(eventInfoView({ storeName: 'My LGS' })?.store).toEqual({ name: 'My LGS', href: null });
    expect(eventInfoView({ storeName: 'My LGS', storeId: '../admin' })?.store).toEqual({ name: 'My LGS', href: null });
  });

  it('is null when nothing was filled in', () => {
    expect(eventInfoView({})).toBeNull();
    expect(eventInfoView({ date: 'soon', location: '  ', storeId: 'abc' })).toBeNull();
    expect(eventInfoView(null)).toBeNull();
  });
});

describe('cleanEventInfo', () => {
  it('keeps only the known fields, trimmed, as strings', () => {
    expect(cleanEventInfo({ date: '2027-01-02', location: ' Atlanta ', storeId: 'abc', storeName: ' Shop ', extra: 1 } as any)).toEqual({
      date: '2027-01-02', location: 'Atlanta', storeId: 'abc', storeName: 'Shop',
    });
    expect(cleanEventInfo(undefined)).toEqual({ date: '', location: '', storeId: '', storeName: '' });
    expect(cleanEventInfo({ date: 5 } as any).date).toBe('');
  });
});
