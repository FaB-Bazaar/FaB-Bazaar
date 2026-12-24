/**
 * GET /api/decks/[deckId] — a private deck embedded in a PUBLISHED article is
 * readable by that article's readers, and by nobody else.
 *
 * The decklist block sends the article's public id (`articlePublicId`; pages
 * cached before 2026-12 send `heroPublicId`). The route used to look for
 * `articleSlug` / `heroSlug`, which nothing sends, so every reader got 404.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({
  deckService: { findByPublicId: vi.fn() },
  articleService: { getArticleByPublicId: vi.fn() },
  userService: { findById: vi.fn() },
}));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));
vi.mock('@/lib/metafy/tokens', () => ({ getValidMetafyAccessToken: vi.fn() }));

import { GET } from './route';
import { deckService, articleService, userService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';

const DECK = 'deck-pub-1';
const ARTICLE = 'art-pub-1';

const article = (over: Record<string, unknown> = {}) => ({
  success: true,
  data: {
    publicId: ARTICLE,
    status: 'published',
    sections: [{ type: 'text', content: 'hi' }, { type: 'decklist-block', deckId: DECK }],
    ...over,
  },
});

const get = (query = '') =>
  GET(new NextRequest(`http://localhost/api/decks/${DECK}${query}`), { params: Promise.resolve({ deckId: DECK }) } as any);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(authenticateRequest).mockResolvedValue({ success: false, error: 'none' } as any);
  vi.mocked(deckService.findByPublicId).mockResolvedValue({
    success: true,
    data: { publicId: DECK, userId: 'owner-1', visibility: 'private', coOwners: [], metadata: { gamePlan: 'secret', other: 1 } },
  } as any);
  vi.mocked(userService.findById).mockResolvedValue({ success: true, data: { username: 'dc_owner' } } as any);
  vi.mocked(articleService.getArticleByPublicId).mockResolvedValue(article() as any);
});

describe('GET /api/decks/[deckId] — private deck embedded in an article', () => {
  it('is readable through the published article that embeds it', async () => {
    const res = await get(`?articlePublicId=${ARTICLE}`);
    expect(res.status).toBe(200);
    expect(vi.mocked(articleService.getArticleByPublicId)).toHaveBeenCalledWith(ARTICLE);
  });

  it('still works for pages that send the id as heroPublicId', async () => {
    expect((await get(`?heroPublicId=${ARTICLE}`)).status).toBe(200);
  });

  it('gives a reader the list but not the owner\'s private notes, and no edit rights', async () => {
    const body = await (await get(`?articlePublicId=${ARTICLE}`)).json();
    expect(body.data.canEdit).toBe(false);
    expect(body.data.metadata.gamePlan).toBeUndefined();
    expect(body.data.metadata.other).toBe(1);
  });

  it('stays hidden with no article named', async () => {
    expect((await get()).status).toBe(404);
  });

  it('stays hidden when the article is a draft', async () => {
    vi.mocked(articleService.getArticleByPublicId).mockResolvedValue(article({ status: 'draft' }) as any);
    expect((await get(`?articlePublicId=${ARTICLE}`)).status).toBe(404);
  });

  it('stays hidden when the article does not embed this deck', async () => {
    vi.mocked(articleService.getArticleByPublicId).mockResolvedValue(
      article({ sections: [{ type: 'decklist-block', deckId: 'another-deck' }, { type: 'text', content: DECK }] }) as any,
    );
    expect((await get(`?articlePublicId=${ARTICLE}`)).status).toBe(404);
  });

  it('stays hidden when the article does not exist', async () => {
    vi.mocked(articleService.getArticleByPublicId).mockResolvedValue({ success: true, data: null } as any);
    expect((await get(`?articlePublicId=nope`)).status).toBe(404);
  });
});
