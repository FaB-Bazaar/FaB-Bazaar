// Shared by the tier-list routes: auth + mapping a service failure to a status.
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/multi-auth';

/**
 * The signed-in caller's user id, or a 401 response. OAuth is allowed because
 * the MCP tier-list tools proxy through these routes with the caller's bearer.
 */
export async function requireUser(
  request: NextRequest,
  body: unknown = {},
): Promise<{ userId: string } | { response: NextResponse }> {
  const auth = await authenticateRequest(request, body as any, { allowOAuth: true });
  if (!auth.success || !auth.userId) {
    return { response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  }
  return { userId: auth.userId };
}

/** Not found (or not yours) → 404; anything else the service refused → 400. */
export function tierListFailure(result: { error: string; code?: string }): NextResponse {
  return NextResponse.json({ error: result.error }, { status: result.code === 'not_found' ? 404 : 400 });
}

export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
