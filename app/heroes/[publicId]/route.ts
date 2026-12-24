import { NextResponse } from 'next/server';
import { notFound } from 'next/navigation';
import { getCachedArticleByPublicId } from '@/lib/article-cache';
import { articlePath } from '@/lib/articles/public-path';

// Hero guides used to be read at /heroes/<publicId>. Every article now lives
// at /articles/<author>/<slug>; this keeps the links people already shared working.
// A route handler, not a page: a page's redirect is streamed inside a 200
// response, which link previews and crawlers don't follow.
export async function GET(_request: Request, { params }: { params: Promise<{ publicId: string }> }) {
  const { publicId } = await params;
  const result = await getCachedArticleByPublicId(publicId);

  if (!result.success || !result.data || result.data.status !== 'published') {
    notFound();
  }

  // Relative Location: behind the proxy the request URL carries an internal host.
  return new NextResponse(null, { status: 307, headers: { Location: articlePath(result.data) } });
}
