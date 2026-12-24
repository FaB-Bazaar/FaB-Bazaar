/**
 * The slug is the article's public address (/articles/<slug>), so it must not
 * move under a published article. Runs against the real local PostgreSQL DB.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, articles } from '@/lib/postgres/schema';
import { PostgresArticleService } from './PostgresArticleService';

const service = new PostgresArticleService();
let userId: string;
let publicId: string;
let slug: string;

async function seed(status: 'draft' | 'published') {
  await db.insert(articles).values({
    id: crypto.randomUUID(), publicId, title: 'Slab Maxx', slug, contentType: 'hero', status,
    authorId: userId, isUserArticle: true, sections: [], content: '', categories: [],
  });
}

beforeEach(async () => {
  userId = crypto.randomUUID();
  publicId = `pub-${crypto.randomUUID().slice(0, 8)}`;
  slug = `custom-${crypto.randomUUID().slice(0, 8)}`;
  await db.insert(users).values({ id: userId, username: `s-${userId.slice(0, 6)}` });
});
afterEach(async () => {
  await db.delete(users).where(eq(users.id, userId));
});

describe('article slug stability', () => {
  it('a published article keeps its slug when the title changes', async () => {
    await seed('published');
    const r = await service.updateUserArticle(publicId, userId, { title: 'A Whole New Title' });
    expect(r.success && r.data.slug).toBe(slug);
  });
  it('saving the same title keeps a hand-picked slug (autosave sends the title every time)', async () => {
    await seed('draft');
    const r = await service.updateUserArticle(publicId, userId, { title: 'Slab Maxx' });
    expect(r.success && r.data.slug).toBe(slug);
  });
  it('a draft follows its title', async () => {
    await seed('draft');
    const unique = `Renamed ${crypto.randomUUID().slice(0, 8)}`;
    const r = await service.updateUserArticle(publicId, userId, { title: unique });
    expect(r.success && r.data.slug).toBe(unique.toLowerCase().replace(/\s+/g, '-'));
  });
  it('an explicit slug still wins on a published article', async () => {
    await seed('published');
    const next = `picked-${crypto.randomUUID().slice(0, 8)}`;
    const r = await service.updateArticle(publicId, userId, { slug: next });
    expect(r.success && r.data.slug).toBe(next);
  });
});
