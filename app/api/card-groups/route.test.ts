/**
 * Unit tests for /api/card-groups and /api/card-groups/[groupId].
 * Card groups are public to read; signed-in users make them on the website
 * (the combos gate: a token is let through for admins only); admins delete.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/services', () => ({
  cardGroupService: {
    listGroupsForCard: vi.fn(), listGroups: vi.fn(), createGroup: vi.fn(), updateGroup: vi.fn(), deleteGroup: vi.fn(),
  },
}));
vi.mock('@/app/api/combos/_auth', () => ({ resolveComboActor: vi.fn(), comboViewerFromSession: vi.fn() }));

import { GET, POST } from './route';
import { PATCH, DELETE } from './[groupId]/route';
import { cardGroupService } from '@/lib/services';
import { resolveComboActor, comboViewerFromSession } from '@/app/api/combos/_auth';

const svc = vi.mocked(cardGroupService);
const mockGate = vi.mocked(resolveComboActor);
const mockViewer = vi.mocked(comboViewerFromSession);
const actor = { userId: 'user-1', isSuperAdmin: false };
const group = (overrides: Record<string, unknown> = {}) => ({
  id: 'g1', authorId: 'user-1', authorUsername: 'dc_cakes', name: 'Cheap boost attacks', description: null,
  query: 'keywords=boost', members: [{ cardUniqueId: 'A', name: 'Zipper Hit', pitch: 1, imageUrl: null, printingId: 'p' }], total: 1,
  createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'), ...overrides,
});
const json = (method: string, url: string, body?: unknown) =>
  new NextRequest(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const ctx = { params: Promise.resolve({ groupId: 'g1' }) };

beforeEach(() => {
  Object.values(svc).forEach((m) => { m.mockReset(); });
  mockGate.mockReset();
  mockGate.mockResolvedValue({ ok: true, actor });
  mockViewer.mockReset();
  mockViewer.mockResolvedValue(null);
});

describe('GET /api/card-groups', () => {
  it('is public: the groups a card is in, without the internal author id', async () => {
    svc.listGroupsForCard.mockResolvedValue({ success: true, data: [group()] } as any);
    const res = await GET(new NextRequest('http://localhost/api/card-groups?card=A'));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(mockGate).not.toHaveBeenCalled();
    expect(svc.listGroupsForCard).toHaveBeenCalledWith('A', { memberLimit: 24 });
    expect(body.data[0]).toMatchObject({ id: 'g1', author: 'cakes', total: 1, canEdit: false, canDelete: false });
    expect(JSON.stringify(body)).not.toContain('user-1');
  });

  it('tells a signed-in author which groups they can edit', async () => {
    mockViewer.mockResolvedValue({ userId: 'user-1', isSuperAdmin: false });
    svc.listGroupsForCard.mockResolvedValue({ success: true, data: [group(), group({ id: 'g2', authorId: 'someone-else' })] } as any);
    const body = await (await GET(new NextRequest('http://localhost/api/card-groups?card=A'))).json();
    expect(body.data.map((g: any) => [g.id, g.canEdit, g.canDelete])).toEqual([['g1', true, false], ['g2', false, false]]);
  });

  it('without a card, lists every group', async () => {
    svc.listGroups.mockResolvedValue({ success: true, data: [group()] } as any);
    const res = await GET(new NextRequest('http://localhost/api/card-groups'));
    expect((await res.json()).data).toHaveLength(1);
    expect(svc.listGroupsForCard).not.toHaveBeenCalled();
  });

  it('reports a service failure as 500', async () => {
    svc.listGroupsForCard.mockResolvedValue({ success: false, error: 'boom' });
    expect((await GET(new NextRequest('http://localhost/api/card-groups?card=A'))).status).toBe(500);
  });
});

describe('POST /api/card-groups', () => {
  it('returns what the gate decided for someone who may not add groups', async () => {
    mockGate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'x' }, { status: 401 }) });
    expect((await POST(json('POST', 'http://localhost/api/card-groups', { name: 'N', query: 'keywords=boost' }))).status).toBe(401);
    expect(svc.createGroup).not.toHaveBeenCalled();
  });

  it('saves the group under the caller, whatever author the browser sends', async () => {
    svc.createGroup.mockResolvedValue({ success: true, data: group() } as any);
    const res = await POST(json('POST', 'http://localhost/api/card-groups', { name: 'N', description: 'd', query: 'keywords=boost', authorId: 'victim' }));
    expect(res.status).toBe(201);
    expect(svc.createGroup).toHaveBeenCalledWith({ authorId: 'user-1', name: 'N', description: 'd', query: 'keywords=boost' });
    expect((await res.json()).data).toMatchObject({ canEdit: true, canDelete: false });
  });

  it('turns a rejected group into 400', async () => {
    svc.createGroup.mockResolvedValue({ success: false, error: 'No cards match those filters', code: 'invalid' });
    expect((await POST(json('POST', 'http://localhost/api/card-groups', { name: 'N', query: 'q=zzz' }))).status).toBe(400);
  });
});

describe('PATCH and DELETE /api/card-groups/[groupId]', () => {
  it('sends an edit to the service as the caller', async () => {
    svc.updateGroup.mockResolvedValue({ success: true, data: group({ name: 'New' }) } as any);
    const res = await PATCH(json('PATCH', 'http://localhost/api/card-groups/g1', { name: 'New', extra: 1 }), ctx);
    expect(res.status).toBe(200);
    expect(svc.updateGroup).toHaveBeenCalledWith('g1', actor, { name: 'New' });
  });

  it('refuses an edit that changes nothing', async () => {
    expect((await PATCH(json('PATCH', 'http://localhost/api/card-groups/g1', {}), ctx)).status).toBe(400);
  });

  it.each([['forbidden', 403], ['not_found', 404], ['invalid', 400]])('turns a %s answer into %i', async (code, status) => {
    svc.updateGroup.mockResolvedValue({ success: false, error: 'nope', code } as any);
    expect((await PATCH(json('PATCH', 'http://localhost/api/card-groups/g1', { name: 'New' }), ctx)).status).toBe(status);
  });

  it('lets the service refuse a delete by someone who is not an admin', async () => {
    svc.deleteGroup.mockResolvedValue({ success: false, error: 'Only an admin can delete a card group', code: 'forbidden' });
    const res = await DELETE(json('DELETE', 'http://localhost/api/card-groups/g1'), ctx);
    expect(res.status).toBe(403);
    expect(svc.deleteGroup).toHaveBeenCalledWith('g1', actor);
  });
});
