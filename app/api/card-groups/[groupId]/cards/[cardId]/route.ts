import { NextRequest, NextResponse } from 'next/server';
import { cardGroupService } from '@/lib/services';
import { toPublicGroup } from '@/lib/card-groups/public-group';
import { resolveComboActor } from '@/app/api/combos/_auth';
import { comboErrorStatus } from '@/app/api/combos/_game';
import type { Rating } from '@/lib/card-groups/group-rules';

type Context = { params: Promise<{ groupId: string; cardId: string }> };

/**
 * PATCH /api/card-groups/[groupId]/cards/[cardId] — a hand edit to one card
 * in a group, by the group's author or an admin. Body: any of
 * { excluded: boolean, rating: 'great' | 'fine' | 'playable' | null, note: string | null }.
 */
export async function PATCH(request: NextRequest, { params }: Context) {
  const body = await request.json().catch(() => ({}));
  const gate = await resolveComboActor(request, body);
  if (!gate.ok) return gate.response;
  const { groupId, cardId } = await params;

  const changes: { excluded?: boolean; rating?: Rating | null; note?: string | null } = {};
  if (typeof body?.excluded === 'boolean') changes.excluded = body.excluded;
  if (body?.rating !== undefined) changes.rating = body.rating;
  if (body?.note !== undefined) changes.note = body.note;
  if (Object.keys(changes).length === 0) {
    return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  }

  const result = await cardGroupService.setCardOverride(groupId, gate.actor, cardId, changes);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true, data: toPublicGroup(result.data, gate.actor) });
}
