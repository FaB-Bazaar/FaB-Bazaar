/**
 * Route unit tests for GET /api/binders/[binderId]/export — who may export.
 *
 * The route must tell the service WHO is asking, so an owner can export their
 * own private binder, and a denied export is a 403 (not a server error).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({
  binderService: {
    getBinder: vi.fn(),
    getAllCardsForExport: vi.fn(),
  },
}));
vi.mock('@/lib/auth/multi-auth', () => ({
  authenticateRequest: vi.fn(),
}));

import { GET } from './route';
import { binderService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';

const mockGetBinder = vi.mocked(binderService.getBinder);
const mockExport = vi.mocked(binderService.getAllCardsForExport);
const mockAuth = vi.mocked(authenticateRequest);

const OWNER = 'owner-1';
const BINDER_ID = 'b1';

const privateBinder = {
  _id: BINDER_ID,
  userId: OWNER,
  name: 'Hidden',
  isPublic: false,
  visibility: { level: 'private' },
};

const call = async () => {
  const req = new NextRequest(`http://localhost/api/binders/${BINDER_ID}/export`);
  return GET(req, { params: Promise.resolve({ binderId: BINDER_ID }) });
};

beforeEach(() => {
  vi.clearAllMocks();
  mockExport.mockResolvedValue({ success: true, data: { cards: [], totalCards: 0 } } as any);
});

describe('GET /api/binders/[binderId]/export — access', () => {
  it('lets the owner export their own private binder', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: OWNER } as any);
    // The real service only returns a private binder to its owner.
    mockGetBinder.mockImplementation(async (_id, requester) =>
      requester === OWNER
        ? ({ success: true, data: privateBinder } as any)
        : ({ success: false, error: 'Access denied: This binder is private' } as any)
    );

    const res = await call();

    expect(mockGetBinder).toHaveBeenCalledWith(BINDER_ID, OWNER);
    expect(res.status).toBe(200);
  });

  it('answers 403 when the service denies access', async () => {
    mockAuth.mockResolvedValue({ success: false, error: 'no session' } as any);
    mockGetBinder.mockResolvedValue({ success: false, error: 'Access denied: This binder is private' } as any);

    const res = await call();

    expect(res.status).toBe(403);
    expect(mockExport).not.toHaveBeenCalled();
  });
});
