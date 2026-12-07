/**
 * Route unit tests for /api/wants/lists (the signed-in user's wants lists)
 * and /api/wants/lists/[listId] (+ /move).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/services', () => ({
  wantsService: {
    listWantsLists: vi.fn(),
    getWantsList: vi.fn(),
    createWantsList: vi.fn(),
    updateWantsList: vi.fn(),
    deleteWantsList: vi.fn(),
    moveWantsItems: vi.fn(),
  },
}));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));

// Import AFTER mocks (vi.mock is hoisted)
import { GET, POST } from './route';
import { GET as GET_ONE, PATCH, DELETE } from './[listId]/route';
import { POST as MOVE } from './[listId]/move/route';
import { wantsService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';

const mockList = vi.mocked(wantsService.listWantsLists);
const mockGetOne = vi.mocked(wantsService.getWantsList);
const mockCreate = vi.mocked(wantsService.createWantsList);
const mockUpdate = vi.mocked(wantsService.updateWantsList);
const mockDelete = vi.mocked(wantsService.deleteWantsList);
const mockMove = vi.mocked(wantsService.moveWantsItems);
const mockAuth = vi.mocked(authenticateRequest);

const req = (url: string, method = 'GET', body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as any;

const params = (listId: string) => ({ params: Promise.resolve({ listId }) });

const LIST = { id: 'l1', name: 'Cube', slug: 'cube', isDefault: false };

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
});

describe('GET /api/wants/lists', () => {
  it('returns the signed-in user\'s lists', async () => {
    mockList.mockResolvedValue({ success: true, data: [LIST] } as any);

    const res = await GET(req('/api/wants/lists'));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: [LIST] });
    expect(mockList).toHaveBeenCalledWith('u1', { includeArchived: false });
  });

  it('includes archived lists when asked', async () => {
    mockList.mockResolvedValue({ success: true, data: [] } as any);
    await GET(req('/api/wants/lists?includeArchived=true'));
    expect(mockList).toHaveBeenCalledWith('u1', { includeArchived: true });
  });

  it('401s when signed out', async () => {
    mockAuth.mockResolvedValue({ success: false, error: 'nope' } as any);
    const res = await GET(req('/api/wants/lists'));
    expect(res.status).toBe(401);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('accepts OAuth callers (MCP tools proxy through this route)', async () => {
    mockList.mockResolvedValue({ success: true, data: [] } as any);
    await GET(req('/api/wants/lists'));
    expect(mockAuth).toHaveBeenCalledWith(expect.anything(), expect.anything(), { allowOAuth: true });
  });
});

describe('POST /api/wants/lists', () => {
  it('creates a list for the signed-in user', async () => {
    mockCreate.mockResolvedValue({ success: true, data: LIST } as any);

    const res = await POST(req('/api/wants/lists', 'POST', { name: 'Cube', description: 'd' }));

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: LIST });
    expect(mockCreate).toHaveBeenCalledWith('u1', { name: 'Cube', description: 'd' });
  });

  it('400s without a name', async () => {
    const res = await POST(req('/api/wants/lists', 'POST', { description: 'd' }));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('400s when the service rejects the name', async () => {
    mockCreate.mockResolvedValue({ success: false, error: 'A wants list needs a name' } as any);
    const res = await POST(req('/api/wants/lists', 'POST', { name: '   ' }));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/wants/lists/[listId] (one address for owner and visitors)', () => {
  it('returns the list and says the caller owns it', async () => {
    mockGetOne.mockResolvedValue({ success: true, data: { ...LIST, userId: 'u1' } } as any);

    const res = await GET_ONE(req('/api/wants/lists/l1'), params('l1'));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { list: { ...LIST, userId: 'u1' }, isOwner: true } });
    expect(mockGetOne).toHaveBeenCalledWith('l1', 'u1');
  });

  it('returns a viewable list to a signed-out visitor, not as owner', async () => {
    mockAuth.mockResolvedValue({ success: false, error: 'no session' } as any);
    mockGetOne.mockResolvedValue({ success: true, data: { ...LIST, userId: 'owner' } } as any);

    const res = await GET_ONE(req('/api/wants/lists/l1'), params('l1'));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.isOwner).toBe(false);
    expect(mockGetOne).toHaveBeenCalledWith('l1', undefined);
  });

  it('403s on a private list that is not the caller\'s', async () => {
    mockGetOne.mockResolvedValue({ success: false, error: 'Access denied: This wants list is private' } as any);
    const res = await GET_ONE(req('/api/wants/lists/l1'), params('l1'));
    expect(res.status).toBe(403);
  });

  it('404s when there is no such list', async () => {
    mockGetOne.mockResolvedValue({ success: true, data: null } as any);
    const res = await GET_ONE(req('/api/wants/lists/l1'), params('l1'));
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/wants/lists/[listId]', () => {
  it('passes only the editable fields to the service', async () => {
    mockUpdate.mockResolvedValue({ success: true, data: LIST } as any);

    const res = await PATCH(
      req('/api/wants/lists/l1', 'PATCH', { name: 'New', pinnedInNav: true, isDefault: true, userId: 'someone-else' }),
      params('l1')
    );

    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith('l1', 'u1', { name: 'New', pinnedInNav: true });
  });

  it('404s when the list is not the caller\'s', async () => {
    mockUpdate.mockResolvedValue({ success: false, error: 'Wants list not found or access denied' } as any);
    const res = await PATCH(req('/api/wants/lists/l1', 'PATCH', { name: 'New' }), params('l1'));
    expect(res.status).toBe(404);
  });

  it('400s when the service refuses the change (archiving Main)', async () => {
    mockUpdate.mockResolvedValue({ success: false, error: 'The Main wants list cannot be archived' } as any);
    const res = await PATCH(req('/api/wants/lists/l1', 'PATCH', { archived: true }), params('l1'));
    expect(res.status).toBe(400);
  });
});

describe('visibility settings through the API', () => {
  it('PATCH passes a visibility change and hideValue to the service', async () => {
    mockUpdate.mockResolvedValue({ success: true, data: LIST } as any);

    await PATCH(
      req('/api/wants/lists/l1', 'PATCH', {
        visibility: { level: 'private', allowInMatching: false, junk: true },
        hideValue: true,
      }),
      params('l1')
    );

    expect(mockUpdate).toHaveBeenCalledWith('l1', 'u1', {
      visibility: { level: 'private', allowInMatching: false },
      hideValue: true,
    });
  });

  it('PATCH 400s on a level that is not public, unlisted or private', async () => {
    const res = await PATCH(req('/api/wants/lists/l1', 'PATCH', { visibility: { level: 'friends' } }), params('l1'));
    expect(res.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('POST creates a list with the chosen visibility', async () => {
    mockCreate.mockResolvedValue({ success: true, data: LIST } as any);

    await POST(req('/api/wants/lists', 'POST', {
      name: 'Buy list',
      visibility: { level: 'private', allowWhoWants: false },
      hideValue: true,
    }));

    expect(mockCreate).toHaveBeenCalledWith('u1', {
      name: 'Buy list',
      description: undefined,
      visibility: { level: 'private', allowWhoWants: false },
      hideValue: true,
    });
  });

  it('POST 400s on a bad level', async () => {
    const res = await POST(req('/api/wants/lists', 'POST', { name: 'X', visibility: { level: 'friends' } }));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('list kind through the API', () => {
  it('POST creates a buy list when asked', async () => {
    mockCreate.mockResolvedValue({ success: true, data: LIST } as any);
    await POST(req('/api/wants/lists', 'POST', { name: 'Buying', kind: 'buylist' }));
    expect(mockCreate).toHaveBeenCalledWith('u1', { name: 'Buying', description: undefined, kind: 'buylist' });
  });

  it('POST 400s on an unknown kind', async () => {
    const res = await POST(req('/api/wants/lists', 'POST', { name: 'X', kind: 'auction' }));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('PATCH never changes a list\'s kind', async () => {
    mockUpdate.mockResolvedValue({ success: true, data: LIST } as any);
    await PATCH(req('/api/wants/lists/l1', 'PATCH', { name: 'New', kind: 'buylist' }), params('l1'));
    expect(mockUpdate).toHaveBeenCalledWith('l1', 'u1', { name: 'New' });
  });
});

describe('DELETE /api/wants/lists/[listId]', () => {
  it('deletes the caller\'s list', async () => {
    mockDelete.mockResolvedValue({ success: true, data: true } as any);
    const res = await DELETE(req('/api/wants/lists/l1', 'DELETE'), params('l1'));
    expect(res.status).toBe(200);
    expect(mockDelete).toHaveBeenCalledWith('l1', 'u1');
  });

  it('400s when the service refuses (deleting Main)', async () => {
    mockDelete.mockResolvedValue({ success: false, error: 'The Main wants list cannot be deleted' } as any);
    const res = await DELETE(req('/api/wants/lists/l1', 'DELETE'), params('l1'));
    expect(res.status).toBe(400);
  });

  it('401s when signed out', async () => {
    mockAuth.mockResolvedValue({ success: false, error: 'nope' } as any);
    const res = await DELETE(req('/api/wants/lists/l1', 'DELETE'), params('l1'));
    expect(res.status).toBe(401);
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

describe('POST /api/wants/lists/[listId]/move', () => {
  it('moves the chosen cards from this list to the target', async () => {
    mockMove.mockResolvedValue({ success: true, data: { moved: 2 } } as any);

    const res = await MOVE(
      req('/api/wants/lists/l1/move', 'POST', { toListId: 'l2', printingIds: ['p1', 'p2'] }),
      params('l1')
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { moved: 2 } });
    expect(mockMove).toHaveBeenCalledWith('u1', 'l1', 'l2', ['p1', 'p2']);
  });

  it('400s without a target list or cards', async () => {
    expect((await MOVE(req('/api/wants/lists/l1/move', 'POST', { printingIds: ['p1'] }), params('l1'))).status).toBe(400);
    expect((await MOVE(req('/api/wants/lists/l1/move', 'POST', { toListId: 'l2', printingIds: [] }), params('l1'))).status).toBe(400);
    expect(mockMove).not.toHaveBeenCalled();
  });

  it('404s when a list is not the caller\'s', async () => {
    mockMove.mockResolvedValue({ success: false, error: 'Wants list not found or access denied' } as any);
    const res = await MOVE(req('/api/wants/lists/l1/move', 'POST', { toListId: 'l2', printingIds: ['p1'] }), params('l1'));
    expect(res.status).toBe(404);
  });
});
