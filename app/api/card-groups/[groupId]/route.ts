import { NextRequest, NextResponse } from 'next/server';
import { cardGroupService } from '@/lib/services';
import { toPublicGroup } from '@/lib/card-groups/public-group';
import { resolveComboActor } from '@/app/api/combos/_auth';
import { comboErrorStatus } from '@/app/api/combos/_game';

type Context = { params: Promise<{ groupId: string }> };

/** PATCH /api/card-groups/[groupId] — the author or an admin: any of { name, description, query }. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const body = await request.json().catch(() => ({}));
  const gate = await resolveComboActor(request, body);
  if (!gate.ok) return gate.response;
  const { groupId } = await params;

  const changes: { name?: string; description?: string | null; query?: string } = {};
  if (body?.name !== undefined) changes.name = body.name;
  if (body?.description !== undefined) changes.description = body.description;
  if (body?.query !== undefined) changes.query = body.query;
  if (Object.keys(changes).length === 0) {
    return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  }

  const result = await cardGroupService.updateGroup(groupId, gate.actor, changes);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true, data: toPublicGroup(result.data, gate.actor) });
}

/** DELETE /api/card-groups/[groupId] — admins only; the service refuses everyone else. */
export async function DELETE(request: NextRequest, { params }: Context) {
  const gate = await resolveComboActor(request);
  if (!gate.ok) return gate.response;
  const { groupId } = await params;
  const result = await cardGroupService.deleteGroup(groupId, gate.actor);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true });
}
