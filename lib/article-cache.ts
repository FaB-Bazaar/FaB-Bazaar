import { unstable_cache } from 'next/cache';
import { articleService } from '@/lib/services';
import type { ArticleDTO } from './services/contracts/IArticleService';
import type { AsyncResult } from './services/contracts/common';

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

/**
 * Cached lookup by slug — the address readers use (/articles/<slug>).
 * Tagged only with articles-published (the public id isn't known up front).
 */
export const getCachedArticleBySlug = (slug: string) => unstable_cache(
  async (): Promise<AsyncResult<ArticleDTO | null>> => {
    return await articleService.getArticleBySlug(slug);
  },
  [`article-by-slug-${slug}`],
  { tags: ['articles-published'], revalidate: 3600 }
)();

/**
 * Cached wrapper for generateStaticParams: the address of every published
 * article, of every content type.
 */
export const getCachedArticleSlugs = unstable_cache(
  async () => {
    const result = await articleService.listArticles(
      { status: 'published' },
      { sort: { createdAt: -1 } }
    );

    if (!result.success) {
      return [];
    }

    return result.data.articles.map(article => article.slug || article.publicId);
  },
  ['article-slugs-for-static-params'],
  {
    tags: ['articles-published'],
    revalidate: 3600,
  }
);
