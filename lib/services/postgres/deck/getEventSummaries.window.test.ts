/**
 * Integration test: getEventSummaries over a window of months — the Decks to
 * Beat page opens on the current month plus the two before it, so its event
 * list has to cover the same span.
 *
 * Far-future eventDates (year 2098) keep these rows apart from real data.
 * Runs against the local Postgres DB. Requires POSTGRES_URL in .env.local.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, decks } from '@/lib/postgres/schema';
import { PostgresDeckService } from './PostgresDeckService';

const service = new PostgresDeckService();

let testUserId: string;

beforeEach(async () => {
  testUserId = crypto.randomUUID();
  await db.insert(users).values({ id: testUserId, username: `test-${testUserId}` });

  const mk = (eventName: string, eventDate: string, overrides: Record<string, unknown> = {}) => ({
    id: crypto.randomUUID(),
    publicId: `esw-${crypto.randomUUID().slice(0, 8)}`,
    userId: testUserId,
    name: `ESW ${crypto.randomUUID().slice(0, 6)}`,
    visibility: 'public' as const,
    featured: true,
    format: 'Classic Constructed' as const,
    eventName,
    eventDate,
    ...overrides,
  });

  await db.insert(decks).values([
    mk('ESW December', '2098-12-31'), // the month before the window
    mk('ESW January', '2099-01-01'),  // first day of the window
    mk('ESW February', '2099-02-14'),
    mk('ESW February', '2099-02-14'),
    mk('ESW March', '2099-03-31'),    // last day of the window
    mk('ESW April', '2099-04-01'),    // the month after
  ]);
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, testUserId));
});

const names = (rows: { eventName: string }[]) => rows.map(r => r.eventName).filter(n => n.startsWith('ESW '));

describe('getEventSummaries', () => {
  it('lists one month by default', async () => {
    const result = await service.getEventSummaries(2099, 3);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(names(result.data)).toEqual(['ESW March']);
  });

  it('lists the end month and the months before it when given a window, newest event first', async () => {
    const result = await service.getEventSummaries(2099, 3, 3);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(names(result.data)).toEqual(['ESW March', 'ESW February', 'ESW January']);
    expect(result.data.find(r => r.eventName === 'ESW February')?.count).toBe(2);
  });

  it('crosses a year boundary', async () => {
    const result = await service.getEventSummaries(2099, 1, 3);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(names(result.data)).toEqual(['ESW January', 'ESW December']);
  });
});
