/**
 * The public URL an article is read at: /articles/<author>/<slug>, for every
 * content type. A slug is unique among its author's articles (migration 0146).
 *
 * Older shapes — /articles/<publicId> and /heroes/<publicId> — redirect here.
 *
 * Pure and client-safe. Cache busting lives in ./revalidate.
 */

/**
 * The author as written in an article address: the username lower-cased,
 * without the internal dc_/gh_ prefix, and with everything that isn't a
 * letter, digit or underscore (dots, spaces, brackets, slashes…) turned into
 * single dashes — usernames like "dc_.name", "name." and "manto.png" are real.
 *
 * The store maps it back to the account with the SAME rule in SQL
 * (articleService.getArticleByAuthorAndSlug) — change both together; a real
 * username wins over a prefixed one. A name with nothing URL-safe in it keeps
 * its own spelling (the address encodes it).
 */
export function authorHandle(username: string): string {
  const bare = username.toLowerCase().replace(/^(dc_|gh_)/, '');
  return bare.replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '') || bare;
}

/** A hand-typed slug made URL-safe: lower-case letters, digits and single dashes. */
export function cleanSlug(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export interface ArticleAddress {
  publicId: string;
  slug?: string | null;
  /** The author's username, as article DTOs carry it. */
  authorName?: string | null;
}

export function articlePath(article: ArticleAddress): string {
  // Without the author only the short link can be built; it redirects.
  if (!article.authorName) return `/articles/${article.publicId}`;
  return fullPath(authorHandle(article.authorName), article.slug || article.publicId);
}

/** A URL part as typed by the reader; a part that isn't valid encoding is used as is. */
export function decodePathPart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function fullPath(author: string, slug: string): string {
  return `/articles/${encodeURIComponent(author)}/${encodeURIComponent(slug)}`;
}

export interface RoutedArticle extends ArticleAddress {
  status: string;
}

export type ArticleRoute<A extends RoutedArticle> =
  | { kind: 'render'; article: A }
  | { kind: 'redirect'; to: string; article: A }
  | { kind: 'notFound' };

export interface ArticleLookups<A extends RoutedArticle> {
  byAuthorAndSlug: (author: string, slug: string) => Promise<A | null>;
  byPublicId: (publicId: string) => Promise<A | null>;
  /** Every PUBLISHED article using the slug. */
  publishedBySlug: (slug: string) => Promise<A[]>;
}

const isPublished = (a: RoutedArticle | null): a is RoutedArticle => !!a && a.status === 'published';

/** What /articles/<author>/<slug> should do. Drafts are never served. */
export async function resolveArticleRoute<A extends RoutedArticle>(
  author: string,
  slug: string,
  lookups: ArticleLookups<A>,
): Promise<ArticleRoute<A>> {
  const exact = await lookups.byAuthorAndSlug(author, slug);
  if (exact) return isPublished(exact) ? { kind: 'render', article: exact } : { kind: 'notFound' };

  // A public id in the slug place: an article with no slug lives there;
  // any other is sent to its real address.
  const byId = await lookups.byPublicId(slug);
  if (isPublished(byId)) {
    const to = articlePath(byId);
    return to === fullPath(authorHandle(author), slug) ? { kind: 'render', article: byId } : { kind: 'redirect', to, article: byId };
  }

  return moved(slug, lookups);
}

/** What /articles/<param> — a link shared before authors were in the address — should do. */
export async function resolveArticleShortLink<A extends RoutedArticle>(
  param: string,
  lookups: ArticleLookups<A>,
): Promise<ArticleRoute<A>> {
  const byId = await lookups.byPublicId(param);
  if (byId) {
    const to = articlePath(byId);
    // With no author on record the only address is this one: don't redirect to itself.
    return isPublished(byId) && to !== `/articles/${param}` ? { kind: 'redirect', to, article: byId } : { kind: 'notFound' };
  }
  return moved(param, lookups);
}

// The author part is wrong or missing (a renamed author, a hand-typed link).
// Follow the slug only when exactly one published article uses it.
async function moved<A extends RoutedArticle>(slug: string, lookups: ArticleLookups<A>): Promise<ArticleRoute<A>> {
  const matches = await lookups.publishedBySlug(slug);
  if (matches.length !== 1 || !matches[0].authorName) return { kind: 'notFound' };
  return { kind: 'redirect', to: articlePath(matches[0]), article: matches[0] };
}
