/**
 * The public URL an article is read at: /articles/<slug>, for every content
 * type. (Hero guides used to live at /heroes/<publicId> and everything else at
 * /articles/<publicId>; both old shapes now redirect here.)
 *
 * Pure and client-safe. Cache busting lives in ./revalidate.
 */
export interface ArticleAddress {
  slug?: string | null;
  publicId: string;
}

export function articlePath(article: ArticleAddress): string {
  return `/articles/${article.slug || article.publicId}`;
}

export interface RoutedArticle extends ArticleAddress {
  status: string;
  contentType?: string;
}

export type ArticleRoute<A extends RoutedArticle> =
  | { kind: 'render'; article: A }
  | { kind: 'redirect'; to: string; article: A }
  | { kind: 'notFound' };

type Lookup<A> = (key: string) => Promise<A | null>;

/**
 * What /articles/<param> should do. The slug is the address; a public id (an
 * old link) redirects to it. Drafts are never served.
 */
export async function resolveArticleRoute<A extends RoutedArticle>(
  param: string,
  lookups: { bySlug: Lookup<A>; byPublicId: Lookup<A> },
): Promise<ArticleRoute<A>> {
  const bySlug = await lookups.bySlug(param);
  if (bySlug) {
    return bySlug.status === 'published' ? { kind: 'render', article: bySlug } : { kind: 'notFound' };
  }

  const byId = await lookups.byPublicId(param);
  if (!byId || byId.status !== 'published') return { kind: 'notFound' };

  const to = articlePath(byId);
  return to === `/articles/${param}` ? { kind: 'render', article: byId } : { kind: 'redirect', to, article: byId };
}
