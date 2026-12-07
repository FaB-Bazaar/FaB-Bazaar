/**
 * Route unit tests for POST /api/wants/add — specifically the null-item edge:
 * the service can report success with a null item (a concurrent remove deleted
 * the row between the write and the re-read), and the route must degrade
 * gracefully instead of 500ing on `.display_name`. Seen live 2026-07-08.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/services', () => ({ wantsService: { addWantsItem: vi.fn(), getWantsStats: vi.fn(), getWantsList: vi.fn() } }));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));
vi.mock('@/lib/discord/discord-webhooks', () => ({ DiscordWebhooks: { sendWantsUpdate: vi.fn() } }));

// Import AFTER mocks (vi.mock is hoisted)
import { POST } from './route';
import { wantsService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import { DiscordWebhooks } from '@/lib/discord/discord-webhooks';

const mockAdd = vi.mocked(wantsService.addWantsItem);
const mockStats = vi.mocked(wantsService.getWantsStats);
const mockAuth = vi.mocked(authenticateRequest);
const mockSendWantsUpdate = vi.mocked(DiscordWebhooks.sendWantsUpdate);

const request = (body: unknown) =>
  new Request('http://localhost/api/wants/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ success: true, userId: 'u1', username: 'tester' } as any);
  mockStats.mockResolvedValue({ success: false, error: 'skip' } as any);
  mockSendWantsUpdate.mockResolvedValue(undefined as any);
  // by default every list is a public wants list (announced in Discord)
  vi.mocked((wantsService as any).getWantsList).mockResolvedValue({
    success: true,
    data: { id: 'main', userId: 'u1', kind: 'wants', visibility: { level: 'public', allowInMatching: true, allowWhoWants: true, allowDiscordCommands: true } },
  });
});

describe('POST /api/wants/add', () => {
  it('adds a single printing and reports success', async () => {
    mockAdd.mockResolvedValue({
      success: true,
      data: { action: 'created', item: { display_name: 'Pummel', foiling: 's', tcg_market: 1 } },
    } as any);

    const res = await POST(request({ printingId: 'pr1', quantity: 1 }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(mockAdd).toHaveBeenCalledWith('u1', expect.objectContaining({ printingId: 'pr1', quantity: 1 }));
  });

  it('does not 500 when the service succeeds with a null item (row deleted concurrently)', async () => {
    mockAdd.mockResolvedValue({ success: true, data: { action: 'created', item: null } } as any);

    const res = await POST(request({ printingId: 'pr1', quantity: 1 }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
  });

  it('does not 500 on a null item in the batch path either', async () => {
    mockAdd.mockResolvedValue({ success: true, data: { action: 'created', item: null } } as any);

    const res = await POST(request({ printings: [{ printingId: 'pr1', quantity: 1 }] }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
  });

  // tcg_low is THE price (project rule): the per-card value that feeds the
  // Discord "wants updated" post must not be the market price.
  it('reports each card\'s value as tcg_low, not tcg_market', async () => {
    mockAdd.mockResolvedValue({
      success: true,
      data: { action: 'created', item: { display_name: 'Pummel', foiling: 's', tcg_low: 3, tcg_market: 10, wantsListId: 'main' } },
    } as any);

    await POST(request({ printingId: 'pr1', quantity: 1 }));
    expect(mockSendWantsUpdate.mock.calls[0][0].cardsAdded[0].value).toBe(3);

    mockSendWantsUpdate.mockClear();
    await POST(request({ printings: [{ printingId: 'pr1', quantity: 1 }] }));
    expect(mockSendWantsUpdate.mock.calls[0][0].cardsAdded[0].value).toBe(3);
  });

  it('falls back to tcg_market only when a card has no low price', async () => {
    mockAdd.mockResolvedValue({
      success: true,
      data: { action: 'created', item: { display_name: 'Pummel', foiling: 's', tcg_low: null, tcg_market: 10, wantsListId: 'main' } },
    } as any);

    await POST(request({ printingId: 'pr1', quantity: 1 }));
    expect(mockSendWantsUpdate.mock.calls[0][0].cardsAdded[0].value).toBe(10);
  });
});


describe('the Discord "updated their wants list" announcement', () => {
  const mockGetList = vi.mocked((wantsService as any).getWantsList);
  const OPEN = { level: 'public', allowInMatching: true, allowWhoWants: true, allowDiscordCommands: true };
  const LISTS: Record<string, any> = {
    open: { id: 'open', userId: 'u1', kind: 'wants', visibility: OPEN },
    secret: { id: 'secret', userId: 'u1', kind: 'wants', visibility: { ...OPEN, level: 'private' } },
    quiet: { id: 'quiet', userId: 'u1', kind: 'wants', visibility: { ...OPEN, allowDiscordCommands: false } },
    buying: { id: 'buying', userId: 'u1', kind: 'buylist', visibility: OPEN },
  };
  const addedTo = (listId: string, name = 'Pummel') =>
    ({ success: true, data: { action: 'created', item: { display_name: name, foiling: 's', tcg_low: 1, wantsListId: listId } } }) as any;
  const settle = () => new Promise((r) => setTimeout(r, 0));

  beforeEach(() => {
    mockGetList.mockImplementation(async (id: string) => ({ success: true, data: LISTS[id] ?? null }));
  });

  it('announces an add to a public wants list', async () => {
    mockAdd.mockResolvedValue(addedTo('open'));
    await POST(request({ printingId: 'pr1', wantsListId: 'open' }));
    await settle();
    expect(mockSendWantsUpdate).toHaveBeenCalledTimes(1);
  });

  it.each(['secret', 'quiet', 'buying'])('says nothing about an add to the %s list', async (listId) => {
    mockAdd.mockResolvedValue(addedTo(listId));
    await POST(request({ printingId: 'pr1', wantsListId: listId }));
    await settle();
    expect(mockSendWantsUpdate).not.toHaveBeenCalled();
  });

  it('announces only the cards that went to an open list', async () => {
    mockAdd.mockResolvedValueOnce(addedTo('open', 'Open Card')).mockResolvedValueOnce(addedTo('secret', 'Secret Card'));
    await POST(request({ printings: [{ printingId: 'a', wantsListId: 'open' }, { printingId: 'b', wantsListId: 'secret' }] }));
    await settle();
    expect(mockSendWantsUpdate).toHaveBeenCalledTimes(1);
    const names = (mockSendWantsUpdate.mock.calls[0][0] as any).cardsAdded.map((c: any) => c.name);
    expect(names).toEqual(['Open Card']);
  });

  it('says nothing when the list cannot be worked out', async () => {
    mockAdd.mockResolvedValue({ success: true, data: { action: 'created', item: null } } as any);
    await POST(request({ printingId: 'pr1' }));
    await settle();
    expect(mockSendWantsUpdate).not.toHaveBeenCalled();
  });
});
