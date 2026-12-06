/**
 * Integration test: the wants count on a PUBLIC profile only counts cards on
 * lists other people may see — a private wants list counts only for its owner.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, wantsItems, wantsLists, printings } from '@/lib/postgres/schema';
import { PostgresUserService } from './PostgresUserService';

const service = new PostgresUserService();

let userId: string;
let username: string;
let p1: string;
let p2: string;

beforeAll(async () => {
  const rows = await db.select({ id: printings.printingId }).from(printings).orderBy(asc(printings.printingId)).limit(2);
  if (rows.length < 2) throw new Error('Need ≥2 printings in DB');
  [p1, p2] = rows.map((r) => r.id);
});

beforeEach(async () => {
  userId = crypto.randomUUID();
  username = `test-${userId}`;
  await db.insert(users).values({ id: userId, username });
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, userId));
});

const wantsCount = async () => {
  const r = await service.getUserProfileWithStats(username);
  if (!r.success || !r.data) throw new Error('profile not found');
  return r.data.wantsCount;
};

describe('getUserProfileWithStats — wantsCount', () => {
  it('counts cards on viewable lists', async () => {
    await db.insert(wantsItems).values({ id: crypto.randomUUID(), userId, printingId: p1 });
    expect(await wantsCount()).toBe(1);
  });

  it('leaves out cards that are only on a private list', async () => {
    await db.insert(wantsItems).values({ id: crypto.randomUUID(), userId, printingId: p1 });
    const secretId = crypto.randomUUID();
    await db.insert(wantsLists).values({ id: secretId, userId, name: 'Secret', slug: 'secret', visibilityLevel: 'private' });
    await db.insert(wantsItems).values({ id: crypto.randomUUID(), userId, wantsListId: secretId, printingId: p2 });

    expect(await wantsCount()).toBe(1);
  });

  it('counts a card on two viewable lists once', async () => {
    await db.insert(wantsItems).values({ id: crypto.randomUUID(), userId, printingId: p1 });
    const cubeId = crypto.randomUUID();
    await db.insert(wantsLists).values({ id: cubeId, userId, name: 'Cube', slug: 'cube' });
    await db.insert(wantsItems).values({ id: crypto.randomUUID(), userId, wantsListId: cubeId, printingId: p1 });

    expect(await wantsCount()).toBe(1);
  });
});
