// /api/tier-lists/[id] — one of the signed-in player's own tier lists.
//   GET     the list
//   PATCH   { name?, format?, tiers? } — tiers are replaced whole
//   DELETE  delete it
// Someone else's list is 404.
import { NextRequest, NextResponse } from 'next/server';
import { tierListService } from '@/lib/services';
import { readJson, requireUser, tierListFailure } from '../_shared';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const user = await requireUser(request);
  if ('response' in user) return user.response;
  const result = await tierListService.getTierList(user.userId, (await params).id);
  if (!result.success) return tierListFailure(result);
  return NextResponse.json({ success: true, data: result.data });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const body = await readJson(request);
  const user = await requireUser(request, body);
  if ('response' in user) return user.response;

  const patch: Record<string, unknown> = {};
  for (const key of ['name', 'format', 'tiers'] as const) {
    if (body[key] !== undefined) patch[key] = body[key];
  }
  const result = await tierListService.updateTierList(user.userId, (await params).id, patch);
  if (!result.success) return tierListFailure(result);
  return NextResponse.json({ success: true, data: result.data });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const user = await requireUser(request);
  if ('response' in user) return user.response;
  const result = await tierListService.deleteTierList(user.userId, (await params).id);
  if (!result.success) return tierListFailure(result);
  return NextResponse.json({ success: true, data: result.data });
}
