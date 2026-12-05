import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/services', () => ({ userService: { findById: vi.fn() } }));
vi.mock('@/lib/partner-api/auth', () => ({ authenticatePartner: vi.fn() }));

import { GET } from './route';
import { userService } from '@/lib/services';
import { authenticatePartner } from '@/lib/partner-api/auth';
import { CALLER, ctx, get } from '../_test/helpers';

const mockAuth = vi.mocked(authenticatePartner);
const mockUser = vi.mocked(userService.findById);

describe('GET /api/partner/v1/me', () => {
  beforeEach(() => {
    mockAuth.mockReset();
    mockUser.mockReset();
    mockAuth.mockResolvedValue(CALLER);
  });

  it("names the FaB Bazaar account the token belongs to, for any partner token", async () => {
    mockUser.mockResolvedValue({ success: true, data: { _id: 'user-1', username: 'dc_mistercakes' } } as never);

    const response = await GET(get('/me'), ctx({}));

    expect(mockAuth).toHaveBeenCalledWith(expect.anything(), null);
    expect(mockUser).toHaveBeenCalledWith('user-1');
    expect(await response.json()).toEqual({
      success: true,
      data: { display_name: 'mistercakes', profile_url: '/profile/dc_mistercakes' },
    });
  });

  it('answers 401 when the token is not accepted', async () => {
    mockAuth.mockResolvedValue({ ok: false, status: 401, code: 'unauthorized', message: 'no' });

    expect((await GET(get('/me'), ctx({}))).status).toBe(401);
    expect(mockUser).not.toHaveBeenCalled();
  });
});
