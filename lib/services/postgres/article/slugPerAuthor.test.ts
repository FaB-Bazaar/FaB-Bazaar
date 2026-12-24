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
import { authorHandle } from '@/lib/articles/public-path';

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

  it('finds an author by the name in the address: any case, internal dc_ prefix left off', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const c = { id: crypto.randomUUID(), username: `dc_Pre${tag}` };
    await db.insert(users).values(c);
    try {
      const made = await create(c.id);
      const clean = await service.getArticleByAuthorAndSlug(`pre${tag}`, slug);
      const raw = await service.getArticleByAuthorAndSlug(`DC_PRE${tag}`, slug);
      expect(clean.success && clean.data?.publicId).toBe(made.success && made.data.publicId);
      expect(raw.success && raw.data?.publicId).toBe(made.success && made.data.publicId);
    } finally {
      await db.delete(users).where(eq(users.id, c.id));
    }
  });

  it('finds an author whose username has dots, spaces and brackets by the URL-safe name', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const c = { id: crypto.randomUUID(), username: `dc_.Odd ${tag} (x).png.` };
    await db.insert(users).values(c);
    try {
      const made = await create(c.id);
      const handle = authorHandle(c.username);
      expect(handle).toBe(`odd-${tag}-x-png`);
      const r = await service.getArticleByAuthorAndSlug(handle, slug);
      expect(r.success && r.data?.publicId).toBe(made.success && made.data.publicId);
    } finally {
      await db.delete(users).where(eq(users.id, c.id));
    }
  });

  it('stores a hand-typed slug URL-safe, on create and on update', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const made = await service.createArticle(a.id, { title, slug: `Odd Slug: ${tag}.v2/x?`, contentType: 'strategy', sections: [] } as any);
    expect(made.success && made.data.slug).toBe(`odd-slug-${tag}-v2-x`);
    if (!made.success) return;
    const upd = await service.updateArticle(made.data.publicId, a.id, { slug: `New.Name ${tag}!` });
    expect(upd.success && upd.data.slug).toBe(`new-name-${tag}`);
  });

  it('a real username wins over a prefixed one with the same clean name', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const plain = { id: crypto.randomUUID(), username: `twin${tag}` };
    const prefixed = { id: crypto.randomUUID(), username: `dc_twin${tag}` };
    await db.insert(users).values([plain, prefixed]);
    try {
      await create(prefixed.id);
      const mine = await create(plain.id);
      const r = await service.getArticleByAuthorAndSlug(`twin${tag}`, slug);
      expect(r.success && r.data?.publicId).toBe(mine.success && mine.data.publicId);
    } finally {
      await db.delete(users).where(eq(users.id, plain.id));
      await db.delete(users).where(eq(users.id, prefixed.id));
    }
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
