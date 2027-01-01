import { NextRequest, NextResponse } from 'next/server';
import { synergyService } from '@/lib/services';
import { toPublicSynergy } from '@/lib/card-groups/public-synergy';
import { resolveComboActor } from '@/app/api/combos/_auth';
import { comboErrorStatus } from '@/app/api/combos/_game';
import type { SynergyInput } from '@/lib/services/postgres/synergy/PostgresSynergyService';

type Context = { params: Promise<{ synergyId: string }> };

/** PATCH /api/synergies/[synergyId] — the author or an admin. `ingredients` replaces the whole list. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const body = await request.json().catch(() => ({}));
  const gate = await resolveComboActor(request, body);
  if (!gate.ok) return gate.response;
  const { synergyId } = await params;

  const changes: SynergyInput = {};
  if (body?.title !== undefined) changes.title = body.title;
  if (body?.reason !== undefined) changes.reason = body.reason;
  if (body?.requirement !== undefined) changes.requirement = body.requirement;
  if (body?.ingredients !== undefined) changes.ingredients = body.ingredients;
  if (Object.keys(changes).length === 0) {
    return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  }

  const result = await synergyService.updateSynergy(synergyId, gate.actor, changes);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true, data: toPublicSynergy(result.data, gate.actor) });
}

/** DELETE /api/synergies/[synergyId] — admins only; the service refuses everyone else. */
export async function DELETE(request: NextRequest, { params }: Context) {
  const gate = await resolveComboActor(request);
  if (!gate.ok) return gate.response;
  const { synergyId } = await params;
  const result = await synergyService.deleteSynergy(synergyId, gate.actor);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true });
}
