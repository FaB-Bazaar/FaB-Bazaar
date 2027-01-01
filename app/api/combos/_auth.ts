import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest, authenticateSession } from '@/lib/auth/multi-auth';
import { userService } from '@/lib/services';
import { canWriteCombos, type ComboActor } from '@/lib/combos/combo-rules';

type Gate =
  | { ok: true; actor: ComboActor }
  | { ok: false; response: NextResponse };

/**
 * Who is changing a combo, card group or synergy. Two rules:
 *   - the rollout (COMBO_WRITE_ROLLOUT): admins only for now, later any
 *     signed-in user;
 *   - non-admins write on the website only: a request that arrives with a
 *     token (MCP, a connected app, the Discord bot) is let through for admins
 *     alone, whatever the rollout.
 */
export async function resolveComboActor(request: NextRequest, body: unknown = {}): Promise<Gate> {
  const authResult = await authenticateRequest(request, body, { allowOAuth: true });
  if (!authResult.success || !authResult.userId) {
    return { ok: false, response: NextResponse.json({ error: authResult.error || 'Not authenticated' }, { status: 401 }) };
  }
  const role = await userService.hasRole(authResult.userId, 'isSuperAdmin');
  const isSuperAdmin = role.success && role.data === true;
  if (authResult.authMethod !== 'session' && !isSuperAdmin) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Combos are managed on the website' }, { status: 403 }),
    };
  }
  const actor: ComboActor = { userId: authResult.userId, isSuperAdmin };
  if (!canWriteCombos(actor)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Adding and editing these is not open to everyone yet' }, { status: 403 }),
    };
  }
  return { ok: true, actor };
}

/**
 * The signed-in website visitor reading a public list, or null. Only used to
 * tell them what they may edit; it never refuses anyone.
 */
export async function comboViewerFromSession(): Promise<ComboActor | null> {
  try {
    const session = await authenticateSession();
    if (!session.success || !session.userId) return null;
    const role = await userService.hasRole(session.userId, 'isSuperAdmin');
    return { userId: session.userId, isSuperAdmin: role.success && role.data === true };
  } catch {
    return null;
  }
}
