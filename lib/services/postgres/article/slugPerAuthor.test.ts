/**
 * A slug belongs to its author (/articles/<author>/<slug>, migration 0146):
 * two authors may use the same one, one author may not use it twice.
 * Runs against the real local PostgreSQL DB.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users } from '@/lib/postgres/schema';
import { PostgresArticleService } from './PostgresArticleService';

const service = new PostgresArticleService();
let a: { id: string; username: string };
let b: { id: string; username: string };
let title: string;
let slug: string;

beforeEach(async () => {
  const tag = crypto.randomUUID().slice(0, 8);
  a = { id: crypto.randomUUID(), username: `sa-${tag}` };
  b = { id: crypto.randomUUID(), username: `sb-${tag}` };
  title = `Shared Title ${tag}`;
  slug = `shared-title-${tag}`;
  await db.insert(users).values([a, b]);
});
afterEach(async () => {
  await db.delete(users).where(eq(users.id, a.id));
  await db.delete(users).where(eq(users.id, b.id));
});

const create = (userId: string) => service.createUserArticle(userId, { title, sections: [], contentType: 'strategy' } as any);

describe('article slugs are per author', () => {
  it('two authors with the same title both get the clean slug', async () => {
    const first = await create(a.id);
    const second = await create(b.id);
    expect(first.success && first.data.slug).toBe(slug);
    expect(second.success && second.data.slug).toBe(slug);
  });

  it('one author using a title twice gets a numbered slug', async () => {
    await create(a.id);
    const again = await create(a.id);
    expect(again.success && again.data.slug).toBe(`${slug}-1`);
  });

  it('getArticleByAuthorAndSlug finds each author\'s own article', async () => {
    const first = await create(a.id);
    const second = await create(b.id);
    const forB = await service.getArticleByAuthorAndSlug(b.username, slug);
    const forA = await service.getArticleByAuthorAndSlug(a.username, slug);
    expect(forB.success && forB.data?.publicId).toBe(second.success && second.data.publicId);
    expect(forA.success && forA.data?.publicId).toBe(first.success && first.data.publicId);
    expect(forA.success && forA.data?.authorName).toBe(a.username);
  });

  it('getArticleByAuthorAndSlug is null for another author', async () => {
    await create(a.id);
    const r = await service.getArticleByAuthorAndSlug('nobody-at-all', slug);
    expect(r).toEqual({ success: true, data: null });
  });

  it('listPublishedBySlug returns every published article with that slug', async () => {
    const first = await create(a.id);
    await create(b.id); // stays a draft
    if (first.success) await service.updateUserArticle(first.data.publicId, a.id, { status: 'published' } as any);
    const r = await service.listPublishedBySlug(slug);
    expect(r.success && r.data.map(x => x.authorName)).toEqual([a.username]);
  });
});
