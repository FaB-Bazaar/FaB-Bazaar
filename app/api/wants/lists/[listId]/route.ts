// /api/wants/lists/[listId] — one of the signed-in user's wants lists.
//   PATCH  { name?, description?, pinnedInNav?, archived?, visibility?, hideValue? }
//   DELETE (never the Main list; its cards go with it)
import { NextRequest, NextResponse } from 'next/server';
import { wantsService } from '@/lib/services';
import type { UpdateWantsListDTO } from '@/lib/services/contracts/IWantsService';
import { listFailure, readJson, readVisibility, requireUser } from '../_shared';

type Params = { params: Promise<{ listId: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  const { listId } = await params;
  const body = await readJson(request);
  const user = await requireUser(request, body);
  if ('response' in user) return user.response;

  // Only the editable fields — never ownership or the default flag.
  const updates: UpdateWantsListDTO = {};
  if (typeof body.name === 'string') updates.name = body.name;
  if (typeof body.description === 'string') updates.description = body.description;
  if (typeof body.pinnedInNav === 'boolean') updates.pinnedInNav = body.pinnedInNav;
  if (typeof body.archived === 'boolean') updates.archived = body.archived;
  if (typeof body.hideValue === 'boolean') updates.hideValue = body.hideValue;

  const visibility = readVisibility(body);
  if (!visibility.ok) return visibility.response;
  if (visibility.value) updates.visibility = visibility.value;

  const result = await wantsService.updateWantsList(listId, user.userId, updates);
  if (!result.success) return listFailure(result.error);

  return NextResponse.json({ success: true, data: result.data });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { listId } = await params;
  const user = await requireUser(request);
  if ('response' in user) return user.response;

  const result = await wantsService.deleteWantsList(listId, user.userId);
  if (!result.success) return listFailure(result.error);

  return NextResponse.json({ success: true, data: { deleted: true } });
}
