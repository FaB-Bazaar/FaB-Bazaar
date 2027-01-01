import { NextRequest, NextResponse } from 'next/server';
import { comboService } from '@/lib/services';
import { toPublicCombo } from '@/lib/combos/public-combo';
import { resolveComboActor } from '@/app/api/combos/_auth';
import { comboErrorStatus } from '@/app/api/combos/_game';

type Context = { params: Promise<{ comboId: string }> };

/** GET /api/combos/[comboId] — one combo, public. */
export async function GET(_request: NextRequest, { params }: Context) {
  const { comboId } = await params;
  const result = await comboService.getCombo(comboId);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
  if (!result.data) return NextResponse.json({ error: 'Combo not found' }, { status: 404 });
  return NextResponse.json({ success: true, data: toPublicCombo(result.data, null) });
}

/**
 * PATCH /api/combos/[comboId] — the author or an admin.
 * Body: any of { title, description, captions } and/or { cards: [{ cardUniqueId, isKey }] }
 * (cards replaces the whole list the combo is filed under).
 */
export async function PATCH(request: NextRequest, { params }: Context) {
  const body = await request.json().catch(() => ({}));
  const gate = await resolveComboActor(request, body);
  if (!gate.ok) return gate.response;
  const { comboId } = await params;

  const text: { title?: string; description?: string | null; captions?: string[] } = {};
  if (body?.title !== undefined) text.title = body.title;
  if (body?.description !== undefined) text.description = body.description;
  if (body?.captions !== undefined) text.captions = body.captions;
  const hasText = Object.keys(text).length > 0;
  const hasCards = body?.cards !== undefined;

  if (!hasText && !hasCards) {
    return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  }
  if (hasCards && !Array.isArray(body.cards)) {
    return NextResponse.json({ error: 'cards must be a list' }, { status: 400 });
  }

  let result = hasText ? await comboService.updateCombo(comboId, gate.actor, text) : null;
  if (result && !result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  if (hasCards) {
    const cards = (body.cards as Array<{ cardUniqueId?: unknown; isKey?: unknown }>).map((card) => ({
      cardUniqueId: String(card?.cardUniqueId ?? ''),
      isKey: card?.isKey === true,
    }));
    result = await comboService.setComboCards(comboId, gate.actor, cards);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
    }
  }
  return NextResponse.json({ success: true, data: toPublicCombo(result!.data, gate.actor) });
}

/** DELETE /api/combos/[comboId] — admins only; the service refuses everyone else. */
export async function DELETE(request: NextRequest, { params }: Context) {
  const gate = await resolveComboActor(request);
  if (!gate.ok) return gate.response;
  const { comboId } = await params;
  const result = await comboService.deleteCombo(comboId, gate.actor);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true });
}
