import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/services', () => ({
  deckService: { listPartnerSharesForUser: vi.fn() },
  oauthService: { listAuthorizedApps: vi.fn() },
}));

import { GET } from './route';
import { auth } from '@/auth';
import { deckService, oauthService } from '@/lib/services';

const mockSession = vi.mocked(auth) as unknown as ReturnType<typeof vi.fn>;
const mockShares = vi.mocked(deckService.listPartnerSharesForUser);
const mockApps = vi.mocked(oauthService.listAuthorizedApps);

const APPS = [
  { client_id: 'cintari', client_name: 'Cintari', client_uri: 'https://cintari.example', scopes: ['decks:read'], authorized_at: new Date() },
  { client_id: 'claude', client_name: 'Claude', scopes: ['read write'], authorized_at: new Date() },
];

describe('GET /api/decks/partner-shares', () => {
  beforeEach(() => {
    for (const m of [mockSession, mockShares, mockApps]) m.mockReset();
    mockSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockApps.mockResolvedValue({ success: true, data: APPS });
    mockShares.mockResolvedValue({ success: true, data: { 'pub-1': ['cintari'], 'pub-2': ['gone-app'] } });
  });

  it('lists the connected apps that can receive decks and, per deck, which of them get it', async () => {
    const response = await GET();
    expect(mockShares).toHaveBeenCalledWith('user-1');
    expect(await response.json()).toEqual({
      success: true,
      data: {
        apps: [{ client_id: 'cintari', name: 'Cintari', site: 'cintari.example' }],
        shares: { 'pub-1': ['cintari'] },
      },
    });
  });

  it('skips the share lookup when no connected app can receive decks', async () => {
    mockApps.mockResolvedValue({ success: true, data: [APPS[1]] });
    const response = await GET();
    expect(await response.json()).toEqual({ success: true, data: { apps: [], shares: {} } });
    expect(mockShares).not.toHaveBeenCalled();
  });

  it('is for the signed-in session only', async () => {
    mockSession.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect(mockApps).not.toHaveBeenCalled();
  });

  it('answers 500 when the shares cannot be read', async () => {
    mockShares.mockResolvedValue({ success: false, error: 'boom' });
    expect((await GET()).status).toBe(500);
  });
});
