/**
 * Unit tests for /api/combos/[comboId]: public read, author/admin edit,
 * admin-only delete. The service decides permission; these check the route
 * hands it the right actor and turns its answers into the right status.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/services', () => ({
  comboService: { getCombo: vi.fn(), updateCombo: vi.fn(), setComboCards: vi.fn(), deleteCombo: vi.fn() },
}));
vi.mock('@/app/api/combos/_auth', () => ({ resolveComboActor: vi.fn() }));

import { GET, PATCH, DELETE } from './route';
import { comboService } from '@/lib/services';
import { resolveComboActor } from '@/app/api/combos/_auth';

const mockGet = vi.mocked(comboService.getCombo);
const mockUpdate = vi.mocked(comboService.updateCombo);
const mockSetCards = vi.mocked(comboService.setComboCards);
const mockDelete = vi.mocked(comboService.deleteCombo);
const mockGate = vi.mocked(resolveComboActor);

const combo = (overrides: Record<string, unknown> = {}) => ({
  id: 'c1', authorId: 'user-1', authorUsername: 'cakes', title: 'T', description: null,
  heroId: null, opponentHeroId: null, snapshot: { turn: 8, steps: [{}] }, captions: [],
  printings: null, stepCards: null, cards: [],
  createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'),
  ...overrides,
});
const ctx = { params: Promise.resolve({ comboId: 'c1' }) };
const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/combos/c1', {
    method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });
const actor = { userId: 'user-1', isSuperAdmin: false };

beforeEach(() => {
  [mockGet, mockUpdate, mockSetCards, mockDelete, mockGate].forEach((m) => { m.mockReset(); });
  mockGate.mockResolvedValue({ ok: true, actor });
});

describe('GET /api/combos/[comboId]', () => {
  it('is public and hides the internal author id', async () => {
    mockGet.mockResolvedValue({ success: true, data: combo() } as any);
    const res = await GET(req('GET'), ctx);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(mockGate).not.toHaveBeenCalled();
    expect(json.data).toMatchObject({ id: 'c1', author: 'cakes' });
    expect(JSON.stringify(json)).not.toContain('user-1');
  });

  it('answers 404 for a combo that does not exist', async () => {
    mockGet.mockResolvedValue({ success: true, data: null });
    expect((await GET(req('GET'), ctx)).status).toBe(404);
  });
});

describe('PATCH /api/combos/[comboId]', () => {
  it('returns what the gate decided for someone who may not edit', async () => {
    mockGate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'x' }, { status: 401 }) });
    expect((await PATCH(req('PATCH', { title: 'New' }), ctx)).status).toBe(401);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('sends a text change to the service as the caller', async () => {
    mockUpdate.mockResolvedValue({ success: true, data: combo({ title: 'New' }) } as any);
    const res = await PATCH(req('PATCH', { title: 'New', description: 'd', captions: ['a'] }), ctx);
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith('c1', actor, { title: 'New', description: 'd', captions: ['a'] });
    expect(mockSetCards).not.toHaveBeenCalled();
    expect((await res.json()).data).toMatchObject({ title: 'New', canEdit: true, canDelete: false });
  });

  it('sends a card list to the service, keeping only the fields it knows', async () => {
    mockSetCards.mockResolvedValue({ success: true, data: combo() } as any);
    const res = await PATCH(req('PATCH', { cards: [{ cardUniqueId: 'A', isKey: true, extra: 1 }, { cardUniqueId: 'B' }] }), ctx);
    expect(res.status).toBe(200);
    expect(mockSetCards).toHaveBeenCalledWith('c1', actor, [{ cardUniqueId: 'A', isKey: true }, { cardUniqueId: 'B', isKey: false }]);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('refuses a request that changes nothing', async () => {
    expect((await PATCH(req('PATCH', {}), ctx)).status).toBe(400);
  });

  it('refuses cards that are not a list', async () => {
    expect((await PATCH(req('PATCH', { cards: 'A' }), ctx)).status).toBe(400);
  });

  it.each([
    ['forbidden', 403],
    ['not_found', 404],
    ['invalid', 400],
    [undefined, 500],
  ])('turns a %s answer into %i', async (code, status) => {
    mockUpdate.mockResolvedValue({ success: false, error: 'nope', code } as any);
    expect((await PATCH(req('PATCH', { title: 'New' }), ctx)).status).toBe(status);
  });

  it('stops before the cards when the text change was refused', async () => {
    mockUpdate.mockResolvedValue({ success: false, error: 'nope', code: 'forbidden' });
    await PATCH(req('PATCH', { title: 'New', cards: [] }), ctx);
    expect(mockSetCards).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/combos/[comboId]', () => {
  it('lets the service refuse a user who is not an admin', async () => {
    mockDelete.mockResolvedValue({ success: false, error: 'Only an admin can delete a combo', code: 'forbidden' });
    const res = await DELETE(req('DELETE'), ctx);
    expect(res.status).toBe(403);
    expect(mockDelete).toHaveBeenCalledWith('c1', actor);
  });

  it('deletes for an admin', async () => {
    mockGate.mockResolvedValue({ ok: true, actor: { userId: 'boss', isSuperAdmin: true } });
    mockDelete.mockResolvedValue({ success: true, data: true });
    const res = await DELETE(req('DELETE'), ctx);
    expect(res.status).toBe(200);
    expect(mockDelete).toHaveBeenCalledWith('c1', { userId: 'boss', isSuperAdmin: true });
  });

  it('turns away a signed-out request', async () => {
    mockGate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'x' }, { status: 401 }) });
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(401);
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
