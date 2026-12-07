/**
 * Route unit tests: every existing wants endpoint accepts an optional wants
 * list and hands it to the service; with none given, behaviour is unchanged
 * (the service falls back to Main / the card's only copy).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/services', () => ({
  wantsService: {
    getUserWants: vi.fn(),
    getTotalWantsQuantity: vi.fn(),
    getWantsStats: vi.fn(),
    addWantsItem: vi.fn(),
    updateWantsItem: vi.fn(),
    removeWantsItem: vi.fn(),
    acquireWantsToBinder: vi.fn(),
  },
  userService: { findById: vi.fn(), getBasicInfo: vi.fn() },
}));
vi.mock('@/lib/auth/multi-auth', () => ({
  authenticateRequest: vi.fn(),
  authenticateSession: vi.fn(),
}));
vi.mock('@/lib/discord/discord-webhooks', () => ({ DiscordWebhooks: { sendWantsUpdate: vi.fn() } }));

// Import AFTER mocks (vi.mock is hoisted)
import { GET as wantsGET, POST as wantsPOST } from './route';
import { POST as addPOST } from './add/route';
import { POST as removePOST } from './remove/route';
import { POST as acquirePOST } from './acquire/route';
import { GET as getGET } from './get/route';
import { PATCH as itemPATCH, DELETE as itemDELETE } from './[id]/route';
import { GET as sharedGET } from './user/[userId]/route';
import { wantsService, userService } from '@/lib/services';
import { authenticateRequest, authenticateSession } from '@/lib/auth/multi-auth';

const svc = vi.mocked(wantsService);

const req = (url: string, method = 'GET', body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as any;

const item = { display_name: 'Pummel', foiling: 's', tcg_market: 1 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(authenticateRequest).mockResolvedValue({ success: true, userId: 'u1', username: 't' } as any);
  vi.mocked(authenticateSession).mockResolvedValue({ success: true, userId: 'u1' } as any);
  svc.getUserWants.mockResolvedValue({ success: true, data: { items: [], total: 0, page: 1, pages: 0 } } as any);
  svc.getWantsStats.mockResolvedValue({ success: false, error: 'skip' } as any);
  svc.addWantsItem.mockResolvedValue({ success: true, data: { action: 'created', item } } as any);
  svc.updateWantsItem.mockResolvedValue({ success: true, data: item } as any);
  svc.removeWantsItem.mockResolvedValue({ success: true, data: { action: 'removed' } } as any);
  svc.acquireWantsToBinder.mockResolvedValue({ success: true, data: { summary: {}, results: [] } } as any);
});

describe('GET /api/wants', () => {
  it('filters to the list in ?listId', async () => {
    await wantsGET(req('/api/wants?listId=l1'));
    expect(svc.getUserWants).toHaveBeenCalledWith('u1', { wantsListId: 'l1', viewerId: 'u1' }, expect.anything());
  });

  it('reads every list when no list is given, as the signed-in user', async () => {
    await wantsGET(req('/api/wants'));
    expect(svc.getUserWants).toHaveBeenCalledWith('u1', { viewerId: 'u1' }, expect.anything());
  });

  it('tells the page which list each card is on', async () => {
    svc.getUserWants.mockResolvedValue({
      success: true,
      data: { items: [{ printingId: 'p1', wantsListId: 'l1', quantity: 1, addedAt: new Date() }], total: 1, page: 1, pages: 1 },
    } as any);
    vi.mocked(userService.getBasicInfo).mockResolvedValue({ success: true, data: { _id: 'u1', username: 'o' } } as any);

    const res = await wantsGET(req('/api/wants?listId=l1'));
    const json = await res.json();

    expect(json.wantsList.cards[0]).toMatchObject({ id: 'p1', wantsListId: 'l1' });
  });

  it('reads another user\'s wants as the signed-in user, never as that user', async () => {
    await wantsGET(req('/api/wants?userId=someone-else'));
    expect(svc.getUserWants).toHaveBeenCalledWith('someone-else', { viewerId: 'u1' }, expect.anything());
  });

  it('counts another user\'s wants as the signed-in user', async () => {
    svc.getTotalWantsQuantity.mockResolvedValue({ success: true, data: 4 } as any);
    await wantsGET(req('/api/wants?userId=someone-else&count=true'));
    expect(svc.getTotalWantsQuantity).toHaveBeenCalledWith('someone-else', 'u1');
  });
});

describe('POST /api/wants', () => {
  it('adds to the list in the body', async () => {
    await wantsPOST(req('/api/wants', 'POST', { printingId: 'p1', wantsListId: 'l1' }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p1', wantsListId: 'l1' }));
  });
});

describe('POST /api/wants/add', () => {
  it('adds a single printing to the list in the body', async () => {
    await addPOST(req('/api/wants/add', 'POST', { printingId: 'p1', wantsListId: 'l1' }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p1', wantsListId: 'l1' }));
  });

  it('adds a batch to the list in the body; a batch item can name its own', async () => {
    await addPOST(req('/api/wants/add', 'POST', {
      wantsListId: 'l1',
      printings: [{ printingId: 'p1' }, { printingId: 'p2', wantsListId: 'l2' }],
    }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p1', wantsListId: 'l1' }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p2', wantsListId: 'l2' }));
  });

  it('names no list when none is given', async () => {
    await addPOST(req('/api/wants/add', 'POST', { printingId: 'p1' }));
    expect(svc.addWantsItem.mock.calls[0][1].wantsListId).toBeUndefined();
  });

  it('passes a price set while adding (buy lists)', async () => {
    await addPOST(req('/api/wants/add', 'POST', { printingId: 'p1', wantsListId: 'l1', offer: { mode: 'percent', value: 85 } }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ offer: { mode: 'percent', value: 85 } }));
  });

  it('a batch item can carry its own price, else the request\'s', async () => {
    await addPOST(req('/api/wants/add', 'POST', {
      wantsListId: 'l1',
      offer: { mode: 'percent', value: 85 },
      printings: [{ printingId: 'p1' }, { printingId: 'p2', offer: { mode: 'fixed', value: 4 } }],
    }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p1', offer: { mode: 'percent', value: 85 } }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p2', offer: { mode: 'fixed', value: 4 } }));
  });

  it('passes a price meant only for cards new to the list', async () => {
    await addPOST(req('/api/wants/add', 'POST', {
      wantsListId: 'l1',
      offerIfNew: { mode: 'percent', value: 85 },
      printings: [{ printingId: 'p1' }, { printingId: 'p2', offer: { mode: 'fixed', value: 4 } }],
    }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p1', offerIfNew: { mode: 'percent', value: 85 } }));
    expect(svc.addWantsItem).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'p2', offer: { mode: 'fixed', value: 4 } }));
  });

  it('sends no price when the request has none', async () => {
    await addPOST(req('/api/wants/add', 'POST', { printingId: 'p1' }));
    expect(svc.addWantsItem.mock.calls[0][1]).not.toHaveProperty('offer');
  });
});

describe('POST /api/wants/remove', () => {
  it('removes a single printing from the list in the body', async () => {
    await removePOST(req('/api/wants/remove', 'POST', { printingId: 'p1', removeAll: true, wantsListId: 'l1' }));
    expect(svc.removeWantsItem).toHaveBeenCalledWith('u1', 'p1', undefined, 'l1');
  });

  it('removes a batch from the list in the body; a batch item can name its own', async () => {
    await removePOST(req('/api/wants/remove', 'POST', {
      wantsListId: 'l1',
      printings: [{ printingId: 'p1', quantity: 2 }, { printingId: 'p2', removeAll: true, wantsListId: 'l2' }],
    }));
    expect(svc.removeWantsItem).toHaveBeenCalledWith('u1', 'p1', 2, 'l1');
    expect(svc.removeWantsItem).toHaveBeenCalledWith('u1', 'p2', undefined, 'l2');
  });
});

describe('PATCH / DELETE /api/wants/[id]', () => {
  const params = { params: Promise.resolve({ id: 'p1' }) };

  it('updates the copy on the list in the body', async () => {
    await itemPATCH(req('/api/wants/p1', 'PATCH', { quantity: 3, wantsListId: 'l1' }), params);
    expect(svc.updateWantsItem).toHaveBeenCalledWith('u1', 'p1', expect.objectContaining({ quantity: 3 }), 'l1');
    // the list is where to look, never a field to write
    expect(svc.updateWantsItem.mock.calls[0][2]).not.toHaveProperty('wantsListId');
  });

  it('removes the copy on the list in ?listId', async () => {
    await itemDELETE(req('/api/wants/p1?listId=l1', 'DELETE'), params);
    expect(svc.removeWantsItem).toHaveBeenCalledWith('u1', 'p1', undefined, 'l1');
  });
});

describe('offers on buy-list cards', () => {
  const params = { params: Promise.resolve({ id: 'p1' }) };

  it('PATCH passes a new offer to the service', async () => {
    await itemPATCH(req('/api/wants/p1', 'PATCH', { offer: { mode: 'percent', value: 80 }, wantsListId: 'l1' }), params);
    expect(svc.updateWantsItem).toHaveBeenCalledWith('u1', 'p1', expect.objectContaining({ offer: { mode: 'percent', value: 80 } }), 'l1');
  });

  it('PATCH passes null to clear the offer', async () => {
    await itemPATCH(req('/api/wants/p1', 'PATCH', { offer: null, wantsListId: 'l1' }), params);
    expect(svc.updateWantsItem.mock.calls[0][2]).toHaveProperty('offer', null);
  });

  it('PATCH leaves the offer alone when the request does not mention it', async () => {
    await itemPATCH(req('/api/wants/p1', 'PATCH', { quantity: 2 }), params);
    expect(svc.updateWantsItem.mock.calls[0][2]).not.toHaveProperty('offer');
  });

  it('PATCH 400s when the service refuses the offer', async () => {
    svc.updateWantsItem.mockResolvedValue({ success: false, error: 'A price can only be set on a card that is on a buy list' } as any);
    const res = await itemPATCH(req('/api/wants/p1', 'PATCH', { offer: { mode: 'fixed', value: 5 } }), params);
    expect(res.status).toBe(400);
  });

  it('the owner\'s cards carry their offer and today\'s price', async () => {
    svc.getUserWants.mockResolvedValue({
      success: true,
      data: {
        items: [{ printingId: 'p1', wantsListId: 'l1', quantity: 1, addedAt: new Date(), offer: { mode: 'percent', value: 80 }, offerPrice: 8 }],
        total: 1, page: 1, pages: 1,
      },
    } as any);
    vi.mocked(userService.getBasicInfo).mockResolvedValue({ success: true, data: { _id: 'u1', username: 'o' } } as any);

    const json = await (await wantsGET(req('/api/wants?listId=l1'))).json();

    expect(json.wantsList.cards[0]).toMatchObject({ offer: { mode: 'percent', value: 80 }, offerPrice: 8 });
  });

  it('a visitor\'s view of a buy list carries each card\'s offer and today\'s price', async () => {
    svc.getUserWants.mockResolvedValue({
      success: true,
      data: {
        items: [{ printingId: 'p1', wantsListId: 'l1', quantity: 1, addedAt: new Date(), offer: { mode: 'fixed', value: 7.5 }, offerPrice: 7.5 }],
        total: 1, page: 1, pages: 1,
      },
    } as any);
    vi.mocked(userService.getBasicInfo).mockResolvedValue({ success: true, data: { _id: 'owner', username: 'o' } } as any);

    const json = await (await sharedGET(req('/api/wants/user/owner?listId=l1'), { params: Promise.resolve({ userId: 'owner' }) })).json();

    expect(json.wantsList.cards[0]).toMatchObject({ offer: { mode: 'fixed', value: 7.5 }, offerPrice: 7.5 });
  });
});

describe('POST /api/wants/acquire', () => {
  it('passes each card\'s list, falling back to the list in the body', async () => {
    await acquirePOST(req('/api/wants/acquire', 'POST', {
      targetBinderId: 'b1',
      wantsListId: 'l1',
      cards: [{ printingId: 'p1', quantity: 1 }, { printingId: 'p2', quantity: 2, wantsListId: 'l2' }],
    }));
    expect(svc.acquireWantsToBinder).toHaveBeenCalledWith('u1', 'b1', [
      { printingId: 'p1', quantity: 1, wantsListId: 'l1' },
      { printingId: 'p2', quantity: 2, wantsListId: 'l2' },
    ]);
  });

  it('names no list when none is given', async () => {
    await acquirePOST(req('/api/wants/acquire', 'POST', { targetBinderId: 'b1', cards: [{ printingId: 'p1', quantity: 1 }] }));
    expect(svc.acquireWantsToBinder).toHaveBeenCalledWith('u1', 'b1', [{ printingId: 'p1', quantity: 1 }]);
  });
});

describe('GET /api/wants/get', () => {
  it('filters to the list in ?listId', async () => {
    await getGET(req('/api/wants/get?listId=l1'));
    expect(svc.getUserWants).toHaveBeenCalledWith('u1', expect.objectContaining({ wantsListId: 'l1' }), expect.anything());
  });

  it('carries each card\'s buy-list price', async () => {
    svc.getUserWants.mockResolvedValue({
      success: true,
      data: { items: [{ printingId: 'p1', quantity: 1, addedAt: new Date(), offer: { mode: 'percent', value: 85 }, offerPrice: 8.5 }], total: 1, page: 1, pages: 1 },
    } as any);
    const json = await (await getGET(req('/api/wants/get?listId=l1'))).json();
    expect(json.cards[0]).toMatchObject({ offer: { mode: 'percent', value: 85 }, offer_price: 8.5 });
  });

  it('reads as the signed-in user, so their own private lists are included', async () => {
    await getGET(req('/api/wants/get'));
    expect(svc.getUserWants).toHaveBeenCalledWith('u1', expect.objectContaining({ viewerId: 'u1' }), expect.anything());
  });
});

describe('GET /api/wants/user/[userId] (the shared page)', () => {
  const params = { params: Promise.resolve({ userId: 'owner' }) };

  beforeEach(() => {
    vi.mocked(userService.getBasicInfo).mockResolvedValue({ success: true, data: { _id: 'owner', username: 'o' } } as any);
  });

  it('reads as nobody when signed out', async () => {
    vi.mocked(authenticateRequest).mockResolvedValue({ success: false, error: 'no session' } as any);
    await sharedGET(req('/api/wants/user/owner'), params);
    expect(svc.getUserWants).toHaveBeenCalledWith('owner', { viewerId: undefined, purpose: 'view' }, expect.anything());
  });

  it('reads as the signed-in viewer, so an owner sees their own private lists', async () => {
    vi.mocked(authenticateRequest).mockResolvedValue({ success: true, userId: 'owner' } as any);
    await sharedGET(req('/api/wants/user/owner'), params);
    expect(svc.getUserWants).toHaveBeenCalledWith('owner', { viewerId: 'owner', purpose: 'view' }, expect.anything());
  });

  it('filters to the list in ?listId', async () => {
    await sharedGET(req('/api/wants/user/owner?listId=l1'), params);
    expect(svc.getUserWants).toHaveBeenCalledWith(
      'owner', { viewerId: 'u1', purpose: 'view', wantsListId: 'l1' }, expect.anything()
    );
  });

  it('reads for Discord when the bot asks, and for nothing broader', async () => {
    await sharedGET(req('/api/wants/user/owner?purpose=discord'), params);
    expect(svc.getUserWants.mock.calls[0][1]).toMatchObject({ purpose: 'discord' });

    svc.getUserWants.mockClear();
    await sharedGET(req('/api/wants/user/owner?purpose=owner'), params);
    expect(svc.getUserWants.mock.calls[0][1]).toMatchObject({ purpose: 'view' });
  });
});
