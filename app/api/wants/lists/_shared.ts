// Shared by the wants-list routes: auth + mapping a service failure to a status.
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import { normalizeWantsListVisibility, type WantsListVisibility } from '@/lib/wants/list-visibility';

/**
 * The signed-in caller's user id, or a 401 response. OAuth is allowed because
 * MCP tools proxy through these routes with the caller's bearer.
 */
export async function requireUser(
  request: NextRequest,
  body: unknown = {}
): Promise<{ userId: string } | { response: NextResponse }> {
  const auth = await authenticateRequest(request, body as any, { allowOAuth: true });
  if (!auth.success || !auth.userId) {
    return { response: NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 }) };
  }
  return { userId: auth.userId };
}

/** not found / not yours -> 404; anything else the service refused -> 400. */
export function listFailure(error: string): NextResponse {
  const status = /not found|access denied/i.test(error) ? 404 : 400;
  return NextResponse.json({ success: false, error }, { status });
}

/**
 * The visibility part of a request body, validated by the shared rules.
 * `value` is undefined when the body has none.
 */
export function readVisibility(
  body: Record<string, unknown>
): { ok: true; value?: Partial<WantsListVisibility> } | { ok: false; response: NextResponse } {
  if (!body.visibility || typeof body.visibility !== 'object') return { ok: true };
  const normalized = normalizeWantsListVisibility(body.visibility as Record<string, unknown>);
  if (!normalized.ok) {
    return { ok: false, response: NextResponse.json({ success: false, error: normalized.error }, { status: 400 }) };
  }
  return { ok: true, value: normalized.value };
}

export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
