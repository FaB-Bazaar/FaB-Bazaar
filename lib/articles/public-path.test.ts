// Every article, whatever its type, is read at /articles/<author>/<slug>.
import { describe, it, expect } from 'vitest';
import { articlePath, authorHandle, cleanSlug, resolveArticleRoute, resolveArticleShortLink, type RoutedArticle } from './public-path';

const published = (over: Partial<RoutedArticle> = {}): RoutedArticle => ({
  publicId: 'pgc6-Q9iy8', slug: 'mechanoid-dash', status: 'published', authorName: 'mistercakes', ...over,
});

const lookups = (articles: RoutedArticle[]) => ({
  byAuthorAndSlug: async (author: string, slug: string) =>
    articles.find(a => a.authorName === author && a.slug === slug) ?? null,
  byPublicId: async (id: string) => articles.find(a => a.publicId === id) ?? null,
  publishedBySlug: async (slug: string) => articles.filter(a => a.slug === slug && a.status === 'published'),
});

describe('articlePath', () => {
  it('is /articles/<author>/<slug> for every content type', () => {
    expect(articlePath(published())).toBe('/articles/mistercakes/mechanoid-dash');
  });
  // Real usernames: dots at either end, file-like endings, spaces, brackets.
  it.each([
    ['dc_.surfinbird69', 'surfinbird69'],
    ['dc_immortalbill.', 'immortalbill'],
    ['dc_manto.png', 'manto-png'],
    ['dc_charles_e._cheese', 'charles_e-_cheese'],
    ['Edenjin (Jev)', 'edenjin-jev'],
    ['The Magic Order', 'the-magic-order'],
    ['master.ponch', 'master-ponch'],
    ['a/b?c#d%e', 'a-b-c-d-e'],
  ])('author %s is written %s: letters, digits, _ and - only', (username, handle) => {
    expect(authorHandle(username)).toBe(handle);
    expect(articlePath(published({ authorName: username }))).toBe(`/articles/${handle}/mechanoid-dash`);
  });
  it('a name with nothing URL-safe in it keeps its own spelling, encoded', () => {
    expect(articlePath(published({ authorName: '日本' }))).toBe(`/articles/${encodeURIComponent('日本')}/mechanoid-dash`);
  });
  it('a hand-typed slug is made URL-safe', () => {
    expect(cleanSlug('  My Deck: v2.0 (final)/draft? ')).toBe('my-deck-v2-0-final-draft');
    expect(cleanSlug('mech-specs-maxx')).toBe('mech-specs-maxx');
    expect(cleanSlug('2026-02-03')).toBe('2026-02-03');
    expect(cleanSlug('...')).toBe('');
  });
  it('drops the internal dc_/gh_ prefix and lower-cases the author', () => {
    expect(articlePath(published({ authorName: 'dc_Heretick' }))).toBe('/articles/heretick/mechanoid-dash');
    expect(articlePath(published({ authorName: 'gh_octo' }))).toBe('/articles/octo/mechanoid-dash');
  });
  it('uses the public id in place of a missing slug', () => {
    expect(articlePath(published({ slug: null }))).toBe('/articles/mistercakes/pgc6-Q9iy8');
  });
  it('falls back to the short link when the author is not known', () => {
    expect(articlePath(published({ authorName: undefined }))).toBe('/articles/pgc6-Q9iy8');
  });
});

describe('resolveArticleRoute (/articles/<author>/<slug>)', () => {
  it('renders a published article at its address', async () => {
    const a = published();
    expect(await resolveArticleRoute('mistercakes', 'mechanoid-dash', lookups([a]))).toEqual({ kind: 'render', article: a });
  });
  it('two authors can use the same slug; each address shows its own article', async () => {
    const mine = published();
    const theirs = published({ publicId: 'other00001', authorName: 'yeoda' });
    const l = lookups([mine, theirs]);
    expect(await resolveArticleRoute('yeoda', 'mechanoid-dash', l)).toEqual({ kind: 'render', article: theirs });
    expect(await resolveArticleRoute('mistercakes', 'mechanoid-dash', l)).toEqual({ kind: 'render', article: mine });
  });
  it('hides a draft', async () => {
    expect(await resolveArticleRoute('mistercakes', 'mechanoid-dash', lookups([published({ status: 'draft' })])))
      .toEqual({ kind: 'notFound' });
  });
  it('an author who was renamed: the old address moves to the new one', async () => {
    const a = published({ authorName: 'cakes' });
    expect(await resolveArticleRoute('mistercakes', 'mechanoid-dash', lookups([a])))
      .toEqual({ kind: 'redirect', to: '/articles/cakes/mechanoid-dash', article: a });
  });
  it('a wrong author with a slug two people share is not found (no guessing)', async () => {
    const l = lookups([published(), published({ publicId: 'other00001', authorName: 'yeoda' })]);
    expect(await resolveArticleRoute('nobody', 'mechanoid-dash', l)).toEqual({ kind: 'notFound' });
  });
  it('an author with an internal prefix renders at the clean address, no redirect loop', async () => {
    const a = published({ authorName: 'dc_Heretick', slug: null });
    // The store finds dc_heretick for "heretick" (see getArticleByAuthorAndSlug); here only the id lookup hits.
    expect(await resolveArticleRoute('heretick', 'pgc6-Q9iy8', lookups([a]))).toEqual({ kind: 'render', article: a });
  });
  it('an article with no slug renders at <author>/<public id>', async () => {
    const a = published({ slug: null });
    expect(await resolveArticleRoute('mistercakes', 'pgc6-Q9iy8', lookups([a]))).toEqual({ kind: 'render', article: a });
  });
  it('a public id in the slug place moves to the slug', async () => {
    const a = published();
    expect(await resolveArticleRoute('mistercakes', 'pgc6-Q9iy8', lookups([a])))
      .toEqual({ kind: 'redirect', to: '/articles/mistercakes/mechanoid-dash', article: a });
  });
});

describe('resolveArticleShortLink (/articles/<id>, the links shared before)', () => {
  it('sends a public id to the full address', async () => {
    const a = published();
    expect(await resolveArticleShortLink('pgc6-Q9iy8', lookups([a])))
      .toEqual({ kind: 'redirect', to: '/articles/mistercakes/mechanoid-dash', article: a });
  });
  it('sends a slug only one author uses to the full address', async () => {
    const a = published();
    expect(await resolveArticleShortLink('mechanoid-dash', lookups([a])))
      .toEqual({ kind: 'redirect', to: '/articles/mistercakes/mechanoid-dash', article: a });
  });
  it('never redirects a short link to itself', async () => {
    // No author on record: the only address that can be built is the short link.
    expect(await resolveArticleShortLink('pgc6-Q9iy8', lookups([published({ authorName: undefined })])))
      .toEqual({ kind: 'notFound' });
  });
  it('is not found for a draft, an unknown id, or a slug two authors share', async () => {
    expect(await resolveArticleShortLink('pgc6-Q9iy8', lookups([published({ status: 'draft' })]))).toEqual({ kind: 'notFound' });
    expect(await resolveArticleShortLink('nope', lookups([]))).toEqual({ kind: 'notFound' });
    const l = lookups([published(), published({ publicId: 'other00001', authorName: 'yeoda' })]);
    expect(await resolveArticleShortLink('mechanoid-dash', l)).toEqual({ kind: 'notFound' });
  });
});
