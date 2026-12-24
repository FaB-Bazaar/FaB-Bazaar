// Every article, whatever its type, is read at /articles/<slug>.
import { describe, it, expect } from 'vitest';
import { articlePath, resolveArticleRoute, type RoutedArticle } from './public-path';

const published = (over: Partial<RoutedArticle> = {}): RoutedArticle => ({
  publicId: 'pgc6-Q9iy8', slug: 'mechanoid-dash', status: 'published', contentType: 'hero', ...over,
});

describe('articlePath', () => {
  it('is /articles/<slug> for every content type', () => {
    expect(articlePath({ slug: 'mechanoid-dash', publicId: 'x' })).toBe('/articles/mechanoid-dash');
  });
  it('falls back to the public id for an article that has no slug', () => {
    expect(articlePath({ slug: null, publicId: 'pgc6-Q9iy8' })).toBe('/articles/pgc6-Q9iy8');
    expect(articlePath({ slug: '', publicId: 'pgc6-Q9iy8' })).toBe('/articles/pgc6-Q9iy8');
  });
});

describe('resolveArticleRoute', () => {
  const lookups = (articles: RoutedArticle[]) => ({
    bySlug: async (s: string) => articles.find(a => a.slug === s) ?? null,
    byPublicId: async (id: string) => articles.find(a => a.publicId === id) ?? null,
  });

  it('renders a published article at its slug — hero guides included', async () => {
    const a = published();
    expect(await resolveArticleRoute('mechanoid-dash', lookups([a]))).toEqual({ kind: 'render', article: a });
  });
  it('sends an old public-id link to the slug', async () => {
    const a = published();
    // The article rides along so the old link still previews with its title.
    expect(await resolveArticleRoute('pgc6-Q9iy8', lookups([a])))
      .toEqual({ kind: 'redirect', to: '/articles/mechanoid-dash', article: a });
  });
  it('renders by public id when the article has no slug (no redirect loop)', async () => {
    const a = published({ slug: null });
    expect(await resolveArticleRoute('pgc6-Q9iy8', lookups([a]))).toEqual({ kind: 'render', article: a });
  });
  it('hides drafts, by slug and by public id', async () => {
    const l = lookups([published({ status: 'draft' })]);
    expect(await resolveArticleRoute('mechanoid-dash', l)).toEqual({ kind: 'notFound' });
    expect(await resolveArticleRoute('pgc6-Q9iy8', l)).toEqual({ kind: 'notFound' });
  });
  it('is not found for an unknown address', async () => {
    expect(await resolveArticleRoute('nope', lookups([]))).toEqual({ kind: 'notFound' });
  });
});
