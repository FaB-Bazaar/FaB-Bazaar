// /api/wants/lists/[listId]
//   GET    one list by ID, for whoever is asking (the owner, or anyone when
//          the list is public/unlisted) + whether the caller owns it. This is
//          what lets /wants/list/[listId] be ONE address for owner and visitors.
// The rest are for the signed-in user's own lists:
//   PATCH  { name?, description?, pinnedInNav?, archived?, visibility?, hideValue? }
//   DELETE (never the Main list; its cards go with it)
import { NextRequest, NextResponse } from 'next/server';
import { wantsService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import type { UpdateWantsListDTO } from '@/lib/services/contracts/IWantsService';
import { listFailure, readJson, readVisibility, requireUser } from '../_shared';

type Params = { params: Promise<{ listId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const { listId } = await params;

  // Signed out is fine: a public or unlisted list is readable by anyone.
  const auth = await authenticateRequest(request, {}, { allowOAuth: true });
  const viewerId = auth.success ? auth.userId : undefined;

  const result = await wantsService.getWantsList(listId, viewerId);
  if (!result.success) {
    const denied = /access denied/i.test(result.error);
    return NextResponse.json({ success: false, error: result.error }, { status: denied ? 403 : 500 });
  }
  if (!result.data) {
    return NextResponse.json({ success: false, error: 'Wants list not found' }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    data: { list: result.data, isOwner: !!viewerId && viewerId === result.data.userId },
  });
}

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
