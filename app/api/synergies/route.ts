import { NextRequest, NextResponse } from 'next/server';
import { synergyService } from '@/lib/services';
import { toPublicSynergy } from '@/lib/card-groups/public-synergy';
import { comboViewerFromSession, resolveComboActor } from '@/app/api/combos/_auth';
import { comboErrorStatus } from '@/app/api/combos/_game';

/**
 * GET /api/synergies?card=<card_unique_id> — public. What a card works with:
 *   asKey         synergies where it is the key card
 *   asIngredient  synergies it is an ingredient of, named directly or through
 *                 a card group, with its rating there
 */
export async function GET(request: NextRequest) {
  const card = new URL(request.url).searchParams.get('card');
  if (!card) return NextResponse.json({ error: 'Name a card' }, { status: 400 });
  const result = await synergyService.listForCard(card);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
  const viewer = await comboViewerFromSession();
  return NextResponse.json({
    success: true,
    data: {
      asKey: result.data.asKey.map((synergy) => toPublicSynergy(synergy, viewer)),
      asIngredient: result.data.asIngredient.map((entry) => ({ ...entry, synergy: toPublicSynergy(entry.synergy, viewer) })),
    },
  });
}

/**
 * POST /api/synergies — a signed-in user records what a card works with.
 * Body: { keyCardUniqueId | keyGroupId, title, reason?, requirement?, ingredients?: [{ cardUniqueId | groupId, rating, reason? }] }.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const gate = await resolveComboActor(request, body);
  if (!gate.ok) return gate.response;

  const result = await synergyService.createSynergy({
    authorId: gate.actor.userId,
    keyCardUniqueId: body?.keyCardUniqueId,
    keyGroupId: body?.keyGroupId,
    title: body?.title,
    reason: body?.reason,
    requirement: body?.requirement,
    ingredients: body?.ingredients,
  });
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true, data: toPublicSynergy(result.data, gate.actor) }, { status: 201 });
}
