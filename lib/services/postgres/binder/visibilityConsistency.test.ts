/**
 * Integration tests: a binder's visibility level and its legacy is_public flag
 * can never disagree, whichever field a caller writes.
 *
 * - visibility_level is the source of truth
 * - is_public is DERIVED by the database (generated column, migration 0141)
 * - a legacy caller that only sends isPublic is translated to a level
 * - read access follows the level
 *
 * Runs against the local Postgres DB. Requires POSTGRES_URL in .env.local.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, binders } from '@/lib/postgres/schema';
import { PostgresBinderService } from './PostgresBinderService';

const service = new PostgresBinderService();

let ownerId: string;
let strangerId: string;

const row = async (binderId: string) => {
  const [r] = await db
    .select({ level: binders.visibilityLevel, isPublic: binders.isPublic })
    .from(binders)
    .where(eq(binders.id, binderId));
  return r;
};

const create = async (data: Record<string, unknown> = {}) => {
  const result = await service.createBinder(ownerId, { name: `vis-${crypto.randomUUID()}`, ...data } as any);
  if (!result.success) throw new Error(result.error);
  return result.data._id;
};

beforeEach(async () => {
  ownerId = crypto.randomUUID();
  strangerId = crypto.randomUUID();
  await db.insert(users).values([
    { id: ownerId, username: `test-${ownerId}` },
    { id: strangerId, username: `test-${strangerId}` },
  ]);
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, ownerId));
  await db.delete(users).where(eq(users.id, strangerId));
});

describe('createBinder', () => {
  it('stores a legacy isPublic=false as a private level', async () => {
    const id = await create({ isPublic: false });
    expect(await row(id)).toEqual({ level: 'private', isPublic: false });
  });

  it('lets the level win when it disagrees with isPublic', async () => {
    const id = await create({ isPublic: true, visibility: { level: 'private' } });
    expect(await row(id)).toEqual({ level: 'private', isPublic: false });
  });

  it('keeps an unlisted binder publicly viewable', async () => {
    const id = await create({ visibility: { level: 'unlisted' } });
    expect(await row(id)).toEqual({ level: 'unlisted', isPublic: true });
  });
});

describe('updateBinder', () => {
  it('makes the binder non-public when only the level is set to private', async () => {
    const id = await create();
    const result = await service.updateBinder(id, ownerId, { visibility: { level: 'private' } } as any);
    expect(result.success).toBe(true);
    expect(await row(id)).toEqual({ level: 'private', isPublic: false });
  });

  it('sets the level to private when only a legacy isPublic=false is sent', async () => {
    const id = await create();
    await service.updateBinder(id, ownerId, { isPublic: false } as any);
    expect(await row(id)).toEqual({ level: 'private', isPublic: false });
  });

  it('keeps an unlisted binder unlisted when a legacy isPublic=true is sent', async () => {
    const id = await create({ visibility: { level: 'unlisted' } });
    await service.updateBinder(id, ownerId, { isPublic: true } as any);
    expect(await row(id)).toEqual({ level: 'unlisted', isPublic: true });
  });

  it('reports the derived isPublic on the returned binder', async () => {
    const id = await create();
    const result = await service.updateBinder(id, ownerId, { visibility: { level: 'private' } } as any);
    if (!result.success) throw new Error(result.error);
    expect(result.data.isPublic).toBe(false);
    expect(result.data.visibility?.level).toBe('private');
  });
});

describe('read access follows the level', () => {
  it('denies a stranger a binder whose level was set to private', async () => {
    const id = await create();
    await service.updateBinder(id, ownerId, { visibility: { level: 'private' } } as any);

    const asStranger = await service.getBinder(id, strangerId);
    expect(asStranger.success).toBe(false);

    const asOwner = await service.getBinder(id, ownerId);
    expect(asOwner.success && asOwner.data?._id).toBe(id);
  });
});

describe('database guarantee', () => {
  it('derives is_public from the level even for a raw SQL write', async () => {
    const id = await create();
    await db.execute(sql`UPDATE binders SET visibility_level = 'private' WHERE id = ${id}`);
    expect(await row(id)).toEqual({ level: 'private', isPublic: false });
  });

  it('refuses a direct write to is_public', async () => {
    const id = await create();
    await expect(
      db.execute(sql`UPDATE binders SET is_public = false WHERE id = ${id}`)
    ).rejects.toThrow();
  });
});

describe('copyBinder', () => {
  it('refuses to copy a private binder for someone who does not own it', async () => {
    const sourceId = await create({ visibility: { level: 'private' } });
    const result = await service.copyBinder(sourceId, strangerId, `copy-${crypto.randomUUID()}`);
    expect(result.success).toBe(false);
  });

  it('makes an enforcePrivacy copy private in both fields', async () => {
    const sourceId = await create();
    const result = await service.copyBinder(sourceId, strangerId, `copy-${crypto.randomUUID()}`, {
      enforcePrivacy: true,
    } as any);
    if (!result.success) throw new Error(result.error);
    expect(await row(result.data._id)).toEqual({ level: 'private', isPublic: false });
  });
});
