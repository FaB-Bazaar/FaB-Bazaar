import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({ userService: { hasRole: vi.fn() } }));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));

import { resolveComboActor } from './_auth';
import { userService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';

const mockAuth = vi.mocked(authenticateRequest);
const mockHasRole = vi.mocked(userService.hasRole);
const request = () => new NextRequest('http://localhost/api/combos', { method: 'POST' });

beforeEach(() => {
  mockAuth.mockReset();
  mockHasRole.mockReset();
  mockHasRole.mockResolvedValue({ success: true, data: false });
});

describe('resolveComboActor (who is changing a combo, and from where)', () => {
  it('turns away a signed-out request with 401', async () => {
    mockAuth.mockResolvedValue({ success: false, error: 'Not authenticated' });
    const gate = await resolveComboActor(request());
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.response.status).toBe(401);
  });

  it('refuses a signed-in user who is not an admin while writing is admin-only', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1', authMethod: 'session' });
    const gate = await resolveComboActor(request());
    expect(gate.ok).toBe(false);
    if (!gate.ok) {
      expect(gate.response.status).toBe(403);
      expect((await gate.response.json()).error).toMatch(/not open/i);
    }
  });

  it('lets an admin through from the website', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'boss', authMethod: 'session' });
    mockHasRole.mockResolvedValue({ success: true, data: true });
    const gate = await resolveComboActor(request());
    expect(gate).toEqual({ ok: true, actor: { userId: 'boss', isSuperAdmin: true } });
  });

  it('refuses an ordinary user coming through an app or MCP token with 403', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1', authMethod: 'oauth' });
    const gate = await resolveComboActor(request());
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.response.status).toBe(403);
  });

  it('refuses the Discord bot acting for an ordinary user', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1', authMethod: 'discordId' });
    const gate = await resolveComboActor(request());
    expect(gate.ok).toBe(false);
  });

  it('lets an admin through from a token, as an admin', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'boss', authMethod: 'oauth' });
    mockHasRole.mockResolvedValue({ success: true, data: true });
    const gate = await resolveComboActor(request());
    expect(gate).toEqual({ ok: true, actor: { userId: 'boss', isSuperAdmin: true } });
  });

  it('does not make someone an admin when the role check fails', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1', authMethod: 'session' });
    mockHasRole.mockResolvedValue({ success: false, error: 'db down' });
    const gate = await resolveComboActor(request());
    expect(gate.ok).toBe(false);
  });

  it('accepts tokens for the auth check, so an admin token is recognised at all', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1', authMethod: 'session' });
    await resolveComboActor(request(), { a: 1 });
    expect(mockAuth).toHaveBeenCalledWith(expect.anything(), { a: 1 }, { allowOAuth: true });
  });
});
