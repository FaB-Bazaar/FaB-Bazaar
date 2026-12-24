import { NextResponse } from 'next/server';
import { notFound } from 'next/navigation';
import { cachedArticleLookups } from '@/lib/article-cache';
import { decodePathPart, resolveArticleShortLink } from '@/lib/articles/public-path';

// /articles/<one part>: a link shared before authors were in the address —
// a public id, or a bare slug. Sends the reader to /articles/<author>/<slug>.
// A route handler so the redirect is a real HTTP one (link previews and
// crawlers don't follow a page's streamed redirect).
export async function GET(_request: Request, { params }: { params: Promise<{ author: string }> }) {
  const { author: param } = await params;
  const route = await resolveArticleShortLink(decodePathPart(param), cachedArticleLookups);

  if (route.kind !== 'redirect') {
    notFound();
  }

  // Relative Location: behind the proxy the request URL carries an internal host.
  return new NextResponse(null, { status: 307, headers: { Location: route.to } });
}
