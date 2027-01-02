// A tournament report's event details — the `event-info` article section:
// the date, where it was, and optionally the store (one of our store pages).
// Pure: shared by the create page, the editors and the reader's page.

export interface EventInfo {
  date: string; // YYYY-MM-DD, or ''
  location: string; // free text: "Atlanta, GA"
  storeId: string; // a store page id, or ''
  storeName: string;
}

export interface EventInfoView {
  date: string; // written out: "January 2, 2027", or ''
  location: string;
  store: { name: string; href: string | null } | null;
}

export const EMPTY_EVENT_INFO: EventInfo = { date: '', location: '', storeId: '', storeName: '' };

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Only the known fields, trimmed — what gets stored in the section. */
export function cleanEventInfo(input: Partial<Record<keyof EventInfo, unknown>> | null | undefined): EventInfo {
  return {
    date: text(input?.date),
    location: text(input?.location),
    storeId: text(input?.storeId),
    storeName: text(input?.storeName),
  };
}

/** "2027-01-02" → "January 2, 2027". The day as written — never shifted by a timezone. */
export function formatEventDate(date: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return '';
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return '';
  return utc.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** What the reader's page shows, or null when nothing usable was filled in. */
export function eventInfoView(section: Partial<Record<keyof EventInfo, unknown>> | null | undefined): EventInfoView | null {
  const info = cleanEventInfo(section);
  const date = formatEventDate(info.date);
  const store = info.storeName
    ? { name: info.storeName, href: /^[\w-]+$/.test(info.storeId) ? `/stores/${info.storeId}` : null }
    : null;
  if (!date && !info.location && !store) return null;
  return { date, location: info.location, store };
}
