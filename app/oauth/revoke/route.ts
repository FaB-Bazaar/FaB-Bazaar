// POST /oauth/revoke — token revocation (RFC 7009). An app ends a player's link
// from its own side (they disconnected in the app, or deleted their account
// there). Revoking either token of a grant ends every grant of that player to
// the app. Known or unknown token: 200 either way, as the RFC asks.
import { NextResponse } from 'next/server';
import { oauthFlowService } from '@/lib/services';
import { applyBasicClientAuth, readOAuthBody } from '@/lib/oauth/client-auth';

const oauthError = (status: number, error: string, error_description: string) =>
  NextResponse.json({ error, error_description }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  let body: FormData | null;
  try {
    body = await readOAuthBody(req);
  } catch {
    return oauthError(400, 'invalid_request', 'Invalid request format');
  }
  if (!body) {
    return oauthError(400, 'invalid_request', 'Content-Type must be application/x-www-form-urlencoded or application/json');
  }
  if (!applyBasicClientAuth(req, body)) {
    return oauthError(400, 'invalid_request', 'client_id in the Authorization header and body do not match');
  }

  const token = body.get('token');
  const clientId = body.get('client_id');
  const clientSecret = body.get('client_secret');
  if (typeof token !== 'string' || !token || typeof clientId !== 'string' || !clientId) {
    return oauthError(400, 'invalid_request', 'token and client authentication are required');
  }

  const result = await oauthFlowService.revokeToken({
    token,
    clientId,
    clientSecret: typeof clientSecret === 'string' && clientSecret ? clientSecret : undefined,
  });
  if (!result.success) {
    if (result.error.includes('credentials')) return oauthError(401, 'invalid_client', result.error);
    return oauthError(503, 'temporarily_unavailable', 'Could not revoke the token; try again.');
  }
  return new NextResponse(null, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
