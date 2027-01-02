/**
 * Route unit tests for /api/tier-lists and /api/tier-lists/[id] — the
 * signed-in player's own tier lists. Mocked service, no DB.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({
  tierListService: {
    listTierLists: vi.fn(), createTierList: vi.fn(), getTierList: vi.fn(),
    updateTierList: vi.fn(), deleteTierList: vi.fn(),
  },
  printingsService: { getCardSummariesByUniqueIds: vi.fn() },
}));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));

// Import AFTER mocks (vi.mock is hoisted)
import { GET, POST } from './route';
import { GET as GET_ONE, PATCH, DELETE } from './[id]/route';
import { GET as GET_HEROES } from './heroes/route';
import { tierListService, printingsService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';

const service = vi.mocked(tierListService);
const mockAuth = vi.mocked(authenticateRequest);

const req = (method: string, body?: unknown, path = '') =>
  new NextRequest(`http://localhost/api/tier-lists${path}`, {
    method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  });
const one = { params: Promise.resolve({ id: 'l1' }) };
const list = { id: 'l1', name: 'A', format: 'cc', tiers: [{ label: 'Top', color: 'red', heroes: ['kano_dracai_of_aether'] }] };
const NOT_FOUND = { success: false, error: 'Tier list not found', code: 'not_found' };

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
  vi.mocked(printingsService.getCardSummariesByUniqueIds).mockResolvedValue({ success: true, data: [] } as any);
});

describe('signed out', () => {
  it.each([
    ['GET list', () => GET(req('GET'))],
    ['POST', () => POST(req('POST', { name: 'A' }))],
    ['GET one', () => GET_ONE(req('GET'), one)],
    ['PATCH', () => PATCH(req('PATCH', { name: 'B' }), one)],
    ['DELETE', () => DELETE(req('DELETE'), one)],
  ])('%s is 401 and never reaches the service', async (_name, call) => {
    mockAuth.mockResolvedValue({ success: false, error: 'nope' } as any);
    expect((await call()).status).toBe(401);
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
  });
});

describe('GET /api/tier-lists', () => {
  it("returns the caller's lists and how to show every hero in them", async () => {
    service.listTierLists.mockResolvedValue({ success: true, data: [list] } as any);
    const res = await GET(req('GET'));
    const body = await res.json();
    expect(service.listTierLists).toHaveBeenCalledWith('u1');
    expect(body.data.lists).toEqual([list]);
    expect(body.data.heroes.kano_dracai_of_aether).toMatchObject({ name: 'Kano, Dracai of Aether' });
  });

  it('accepts an assistant acting for the player (OAuth)', async () => {
    service.listTierLists.mockResolvedValue({ success: true, data: [] } as any);
    await GET(req('GET'));
    expect(mockAuth.mock.calls[0][2]).toMatchObject({ allowOAuth: true });
  });
});

describe('POST /api/tier-lists', () => {
  it('creates the list for the caller', async () => {
    service.createTierList.mockResolvedValue({ success: true, data: list } as any);
    const res = await POST(req('POST', { name: 'A', tiers: [] }));
    expect(res.status).toBe(201);
    expect(service.createTierList).toHaveBeenCalledWith('u1', { name: 'A', tiers: [] });
    expect((await res.json()).data).toEqual(list);
  });

  it('answers 400 with the problems when the list is refused', async () => {
    service.createTierList.mockResolvedValue({ success: false, code: 'invalid', error: '"Gandalf" in Top: no hero' } as any);
    const res = await POST(req('POST', { name: 'A' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('Gandalf');
  });
});

describe('/api/tier-lists/[id]', () => {
  it('GET returns the list', async () => {
    service.getTierList.mockResolvedValue({ success: true, data: list } as any);
    const res = await GET_ONE(req('GET'), one);
    expect(service.getTierList).toHaveBeenCalledWith('u1', 'l1');
    expect((await res.json()).data).toEqual(list);
  });

  it('PATCH passes only name, format and tiers', async () => {
    service.updateTierList.mockResolvedValue({ success: true, data: list } as any);
    await PATCH(req('PATCH', { name: 'B', userId: 'someone-else' }), one);
    expect(service.updateTierList).toHaveBeenCalledWith('u1', 'l1', { name: 'B' });
  });

  it('DELETE deletes it', async () => {
    service.deleteTierList.mockResolvedValue({ success: true, data: { id: 'l1' } } as any);
    const res = await DELETE(req('DELETE'), one);
    expect(res.status).toBe(200);
    expect(service.deleteTierList).toHaveBeenCalledWith('u1', 'l1');
  });

  it("is 404 for a list that is not the caller's", async () => {
    service.getTierList.mockResolvedValue(NOT_FOUND as any);
    service.updateTierList.mockResolvedValue(NOT_FOUND as any);
    service.deleteTierList.mockResolvedValue(NOT_FOUND as any);
    expect((await GET_ONE(req('GET'), one)).status).toBe(404);
    expect((await PATCH(req('PATCH', { name: 'B' }), one)).status).toBe(404);
    expect((await DELETE(req('DELETE'), one)).status).toBe(404);
  });
});

describe('GET /api/tier-lists/heroes', () => {
  it('lists every hero of the format, adult cards for Classic Constructed', async () => {
    const body = await (await GET_HEROES(req('GET', undefined, '/heroes?format=cc'))).json();
    expect(body.data.heroes.kano_dracai_of_aether).toMatchObject({ name: 'Kano, Dracai of Aether', classes: ['wizard'] });
    expect(body.data.heroes.kano).toBeUndefined();
  });

  it('lists young heroes for Blitz', async () => {
    const body = await (await GET_HEROES(req('GET', undefined, '/heroes?format=blitz'))).json();
    expect(body.data.heroes.kano).toBeDefined();
  });

  it('refuses an unknown format', async () => {
    expect((await GET_HEROES(req('GET', undefined, '/heroes?format=draft'))).status).toBe(400);
  });
});
