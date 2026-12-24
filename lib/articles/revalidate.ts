import { revalidatePath, revalidateTag } from 'next/cache';

/**
 * Drop every cached reader page after an article changes: the article pages
 * and the index. All of them, not one path — an article is reachable by slug
 * AND by old id links, and a slug can change while it is a draft. There are
 * few articles; this is cheap. (/heroes/<id> is an uncached redirect.)
 */
export function revalidateArticlePages(): void {
  revalidateTag('articles-published');
  revalidatePath('/articles/[author]/[slug]', 'page');
  revalidatePath('/guides');
}
