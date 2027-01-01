/**
 * Unit tests for /api/synergies, /api/synergies/[synergyId] and the per-card
 * edit of a card group. Public to read; signed-in users write on the website
 * (the combos gate); admins delete.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/services', () => ({
  synergyService: { listForCard: vi.fn(), createSynergy: vi.fn(), updateSynergy: vi.fn(), deleteSynergy: vi.fn() },
  cardGroupService: { setCardOverride: vi.fn() },
}));
vi.mock('@/app/api/combos/_auth', () => ({ resolveComboActor: vi.fn(), comboViewerFromSession: vi.fn() }));

import { GET, POST } from './route';
import { PATCH, DELETE } from './[synergyId]/route';
import { PATCH as PATCH_GROUP_CARD } from '../card-groups/[groupId]/cards/[cardId]/route';
import { synergyService, cardGroupService } from '@/lib/services';
import { resolveComboActor, comboViewerFromSession } from '@/app/api/combos/_auth';

const svc = vi.mocked(synergyService);
const mockOverride = vi.mocked(cardGroupService.setCardOverride);
const mockGate = vi.mocked(resolveComboActor);
const mockViewer = vi.mocked(comboViewerFromSession);
const actor = { userId: 'user-1', isSuperAdmin: false };
const card = (name: string) => ({ cardUniqueId: name, name, pitch: 1, imageUrl: null, printingId: null });
const synergy = (overrides: Record<string, unknown> = {}) => ({
  id: 's1', authorId: 'user-1', authorUsername: 'dc_cakes', keyCard: card('Pulsewave Harpoon'), keyGroup: null, title: 'Harpoon off boosts',
  reason: 'why', requirement: null, ingredients: [], examples: [],
  createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'), ...overrides,
});
const req = (method: string, url: string, body?: unknown) =>
  new NextRequest(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const ctx = { params: Promise.resolve({ synergyId: 's1' }) };

beforeEach(() => {
  Object.values(svc).forEach((m) => { m.mockReset(); });
  mockOverride.mockReset();
  mockGate.mockReset();
  mockGate.mockResolvedValue({ ok: true, actor });
  mockViewer.mockReset();
  mockViewer.mockResolvedValue(null);
});

describe('GET /api/synergies', () => {
  it('is public: what a card works with, without internal author ids', async () => {
    svc.listForCard.mockResolvedValue({ success: true, data: {
      asKey: [synergy()],
      asIngredient: [{ synergy: synergy({ id: 's2' }), rating: 'great', reason: 'r', viaGroup: { id: 'g', name: 'Cheap boost attacks' }, cardNote: null }],
    } } as any);
    const res = await GET(new NextRequest('http://localhost/api/synergies?card=A'));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(mockGate).not.toHaveBeenCalled();
    expect(svc.listForCard).toHaveBeenCalledWith('A');
    expect(body.data.asKey[0]).toMatchObject({ id: 's1', author: 'cakes', canEdit: false, canDelete: false });
    expect(body.data.asIngredient[0]).toMatchObject({ rating: 'great', viaGroup: { name: 'Cheap boost attacks' }, synergy: { id: 's2', author: 'cakes' } });
    expect(JSON.stringify(body)).not.toContain('user-1');
  });

  it('tells a signed-in author which synergies they can edit', async () => {
    mockViewer.mockResolvedValue({ userId: 'user-1', isSuperAdmin: false });
    svc.listForCard.mockResolvedValue({ success: true, data: { asKey: [synergy()], asIngredient: [] } } as any);
    const body = await (await GET(new NextRequest('http://localhost/api/synergies?card=A'))).json();
    expect(body.data.asKey[0]).toMatchObject({ canEdit: true, canDelete: false });
  });

  it('needs a card', async () => {
    expect((await GET(new NextRequest('http://localhost/api/synergies'))).status).toBe(400);
  });
});

describe('POST /api/synergies', () => {
  it('returns what the gate decided for someone who may not add synergies', async () => {
    mockGate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'x' }, { status: 401 }) });
    expect((await POST(req('POST', 'http://localhost/api/synergies', { title: 'T' }))).status).toBe(401);
    expect(svc.createSynergy).not.toHaveBeenCalled();
  });

  it('saves under the caller, whatever author the browser sends', async () => {
    svc.createSynergy.mockResolvedValue({ success: true, data: synergy() } as any);
    const body = { keyCardUniqueId: 'K', title: 'T', reason: 'why', requirement: 'needs', ingredients: [{ groupId: 'g', rating: 'great' }], authorId: 'victim' };
    const res = await POST(req('POST', 'http://localhost/api/synergies', body));
    expect(res.status).toBe(201);
    expect(svc.createSynergy).toHaveBeenCalledWith({ authorId: 'user-1', keyCardUniqueId: 'K', keyGroupId: undefined, title: 'T', reason: 'why', requirement: 'needs', ingredients: [{ groupId: 'g', rating: 'great' }] });
    expect((await res.json()).data).toMatchObject({ canEdit: true, canDelete: false });
  });

  it('passes a key group on when the synergy is about a whole group', async () => {
    svc.createSynergy.mockResolvedValue({ success: true, data: synergy() } as any);
    await POST(req('POST', 'http://localhost/api/synergies', { keyGroupId: 'G', title: 'T' }));
    expect(svc.createSynergy).toHaveBeenCalledWith(expect.objectContaining({ keyGroupId: 'G', authorId: 'user-1' }));
  });

  it('turns a rejected synergy into 400', async () => {
    svc.createSynergy.mockResolvedValue({ success: false, error: 'Unknown key card', code: 'invalid' });
    expect((await POST(req('POST', 'http://localhost/api/synergies', { title: 'T' }))).status).toBe(400);
  });
});

describe('PATCH and DELETE /api/synergies/[synergyId]', () => {
  it('sends only the fields given, as the caller', async () => {
    svc.updateSynergy.mockResolvedValue({ success: true, data: synergy({ title: 'New' }) } as any);
    const res = await PATCH(req('PATCH', 'http://localhost/api/synergies/s1', { title: 'New', ingredients: [], extra: 1 }), ctx);
    expect(res.status).toBe(200);
    expect(svc.updateSynergy).toHaveBeenCalledWith('s1', actor, { title: 'New', ingredients: [] });
  });

  it('refuses an edit that changes nothing', async () => {
    expect((await PATCH(req('PATCH', 'http://localhost/api/synergies/s1', {}), ctx)).status).toBe(400);
  });

  it.each([['forbidden', 403], ['not_found', 404], ['invalid', 400]])('turns a %s answer into %i', async (code, status) => {
    svc.updateSynergy.mockResolvedValue({ success: false, error: 'nope', code } as any);
    expect((await PATCH(req('PATCH', 'http://localhost/api/synergies/s1', { title: 'x' }), ctx)).status).toBe(status);
  });

  it('lets the service refuse a delete by someone who is not an admin', async () => {
    svc.deleteSynergy.mockResolvedValue({ success: false, error: 'Only an admin can delete a synergy', code: 'forbidden' });
    const res = await DELETE(req('DELETE', 'http://localhost/api/synergies/s1'), ctx);
    expect(res.status).toBe(403);
    expect(svc.deleteSynergy).toHaveBeenCalledWith('s1', actor);
  });
});

describe('PATCH /api/card-groups/[groupId]/cards/[cardId]', () => {
  const groupCtx = { params: Promise.resolve({ groupId: 'g1', cardId: 'C1' }) };
  const group = { id: 'g1', authorId: 'user-1', authorUsername: 'cakes', name: 'G', description: null, query: 'keywords=boost', members: [], total: 0, excludedCards: [], createdAt: new Date(), updatedAt: new Date() };

  it('removes a card from the group, or rates it, as the caller', async () => {
    mockOverride.mockResolvedValue({ success: true, data: group } as any);
    const res = await PATCH_GROUP_CARD(req('PATCH', 'http://localhost/api/card-groups/g1/cards/C1', { excluded: true, rating: 'playable', note: 'n', extra: 1 }), groupCtx);
    expect(res.status).toBe(200);
    expect(mockOverride).toHaveBeenCalledWith('g1', actor, 'C1', { excluded: true, rating: 'playable', note: 'n' });
  });

  it('refuses an edit that changes nothing', async () => {
    expect((await PATCH_GROUP_CARD(req('PATCH', 'http://localhost/api/card-groups/g1/cards/C1', {}), groupCtx)).status).toBe(400);
  });

  it('turns a refusal into the right status', async () => {
    mockOverride.mockResolvedValue({ success: false, error: 'nope', code: 'forbidden' });
    expect((await PATCH_GROUP_CARD(req('PATCH', 'http://localhost/api/card-groups/g1/cards/C1', { excluded: true }), groupCtx)).status).toBe(403);
  });
});
