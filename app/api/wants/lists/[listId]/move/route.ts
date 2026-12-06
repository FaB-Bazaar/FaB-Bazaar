// POST /api/wants/lists/[listId]/move { toListId, printingIds[] }
// Move cards from this list to another of the signed-in user's lists. A card
// already on the target list is merged (quantities add up).
import { NextRequest, NextResponse } from 'next/server';
import { wantsService } from '@/lib/services';
import { listFailure, readJson, requireUser } from '../../_shared';

export async function POST(request: NextRequest, { params }: { params: Promise<{ listId: string }> }) {
  const { listId } = await params;
  const body = await readJson(request);
  const user = await requireUser(request, body);
  if ('response' in user) return user.response;

  const toListId = typeof body.toListId === 'string' ? body.toListId : '';
  const printingIds = Array.isArray(body.printingIds)
    ? body.printingIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  if (!toListId || printingIds.length === 0) {
    return NextResponse.json(
      { success: false, error: 'toListId and at least one printing id are required' },
      { status: 400 }
    );
  }

  const result = await wantsService.moveWantsItems(user.userId, listId, toListId, printingIds);
  if (!result.success) return listFailure(result.error);

  return NextResponse.json({ success: true, data: result.data });
}
