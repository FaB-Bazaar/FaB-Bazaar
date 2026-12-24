import { unstable_cache } from 'next/cache';
import { articleService } from '@/lib/services';
import type { ArticleDTO } from './services/contracts/IArticleService';
import type { AsyncResult } from './services/contracts/common';
import { authorHandle, type ArticleLookups } from './articles/public-path';

/**
 * Cached wrapper for articleService.getArticleByPublicId
 *
 * Cache tags:
 * - article-{publicId} - Specific article
 * - articles-published - All published articles
 */
export const getCachedArticleByPublicId = (publicId: string) => unstable_cache(
  async (): Promise<AsyncResult<ArticleDTO | null>> => {
    return await articleService.getArticleByPublicId(publicId);
  },
  // Cache key (must be pure function)
  [`article-by-publicId-${publicId}`],
  {
    // Tags for invalidation
    tags: [`article-${publicId}`, 'articles-published'],
    // Fallback TTL (1 hour)
    revalidate: 3600,
  }
)();

const data = <T,>(r: AsyncResult<T>): T | null => (r.success ? r.data ?? null : null);

// Finds the article behind /articles/<author>/<slug>. Tagged only with
// articles-published: the public id isn't known until it is found.
const findByAuthorAndSlug = (author: string, slug: string) => unstable_cache(
  async (): Promise<AsyncResult<ArticleDTO | null>> => {
    return await articleService.getArticleByAuthorAndSlug(author, slug);
  },
  [`article-by-author-slug-${author.toLowerCase()}/${slug}`],
  { tags: ['articles-published'], revalidate: 3600 }
)();

const findPublishedBySlug = (slug: string) => unstable_cache(
  async (): Promise<AsyncResult<ArticleDTO[]>> => {
    return await articleService.listPublishedBySlug(slug);
  },
  [`articles-published-by-slug-${slug}`],
  { tags: ['articles-published'], revalidate: 3600 }
)();

/**
 * The lookups the article routes resolve with (lib/articles/public-path).
 *
 * The author+slug lookup only FINDS the article; the copy that is served
 * comes from the by-id cache, so a page carries the article's own cache tag
 * and an edit, unpublish or delete drops it at once.
 */
export const cachedArticleLookups: ArticleLookups<ArticleDTO> = {
  byAuthorAndSlug: async (author, slug) => {
    const found = data(await findByAuthorAndSlug(author, slug));
    if (!found) return null;
    const fresh = data(await getCachedArticleByPublicId(found.publicId));
    return fresh && fresh.slug === slug ? fresh : null;
  },
  byPublicId: async (publicId) => data(await getCachedArticleByPublicId(publicId)),
  publishedBySlug: async (slug) => data(await findPublishedBySlug(slug)) ?? [],
};

/**
 * Cached wrapper for generateStaticParams: the address of every published
 * article, of every content type.
 */
export const getCachedArticleAddresses = unstable_cache(
  async () => {
    const result = await articleService.listArticles(
      { status: 'published' },
      { sort: { createdAt: -1 } }
    );

    if (!result.success) {
      return [];
    }

    return result.data.articles
      .filter(article => article.authorName)
      .map(article => ({ author: authorHandle(article.authorName as string), slug: article.slug || article.publicId }));
  },
  ['article-addresses-for-static-params'],
  {
    tags: ['articles-published'],
    revalidate: 3600,
  }
);
