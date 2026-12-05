/**
 * Route unit tests for POST /oauth/revoke (RFC 7009).
 *
 * The client authenticates as at the token endpoint (client_secret_post or an
 * Authorization: Basic header); a known or unknown token both answer 200, as
 * the RFC asks, so a client can't probe which tokens exist.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/services', () => ({
  oauthFlowService: { revokeToken: vi.fn() },
}));

import { POST } from './route';
import { oauthFlowService } from '@/lib/services';

const mockRevoke = vi.mocked(oauthFlowService.revokeToken);

const CLIENT_ID = 'mcp_test_client';
const CLIENT_SECRET = 'test-secret';

function revokeRequest(params: Record<string, string>, authorization?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  if (authorization) headers.authorization = authorization;
  return new Request('https://fabbazaar.app/oauth/revoke', {
    method: 'POST',
    headers,
    body: new URLSearchParams(params).toString(),
  });
}

const basic = (id: string, secret: string) =>
  'Basic ' + Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64');

beforeEach(() => {
  mockRevoke.mockReset();
  mockRevoke.mockResolvedValue({ success: true, data: { revoked: true } });
});

describe('POST /oauth/revoke', () => {
  it('revokes with credentials in the body and answers 200', async () => {
    const res = await POST(revokeRequest({ token: 'rt', token_type_hint: 'refresh_token', client_id: CLIENT_ID, client_secret: CLIENT_SECRET }));

    expect(res.status).toBe(200);
    expect(mockRevoke).toHaveBeenCalledWith({ token: 'rt', clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  });

  it('accepts the client from an Authorization: Basic header', async () => {
    const res = await POST(revokeRequest({ token: 'rt' }, basic(CLIENT_ID, CLIENT_SECRET)));

    expect(res.status).toBe(200);
    expect(mockRevoke).toHaveBeenCalledWith({ token: 'rt', clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  });

  it('answers 200 for a token it does not know', async () => {
    mockRevoke.mockResolvedValue({ success: true, data: { revoked: false } });

    expect((await POST(revokeRequest({ token: 'unknown', client_id: CLIENT_ID, client_secret: CLIENT_SECRET }))).status).toBe(200);
  });

  it('answers 401 invalid_client when the client credentials are wrong', async () => {
    mockRevoke.mockResolvedValue({ success: false, error: 'Invalid client credentials' });

    const res = await POST(revokeRequest({ token: 'rt', client_id: CLIENT_ID }));

    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('invalid_client');
  });

  it('answers 503 temporarily_unavailable when revocation fails for another reason, so the app retries', async () => {
    mockRevoke.mockResolvedValue({ success: false, error: 'db down' });

    const res = await POST(revokeRequest({ token: 'rt', client_id: CLIENT_ID, client_secret: CLIENT_SECRET }));

    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('temporarily_unavailable');
  });

  it('answers 400 invalid_request without a token or a client', async () => {
    const noToken = await POST(revokeRequest({ client_id: CLIENT_ID }));
    const noClient = await POST(revokeRequest({ token: 'rt' }));

    expect(noToken.status).toBe(400);
    expect((await noToken.json()).error).toBe('invalid_request');
    expect(noClient.status).toBe(400);
    expect(mockRevoke).not.toHaveBeenCalled();
  });
});
