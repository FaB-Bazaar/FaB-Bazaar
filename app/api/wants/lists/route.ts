// /api/wants/lists — the signed-in user's wants lists.
//   GET  ?includeArchived=true   list (Main first, with card counts)
//   POST { name, description?, visibility?, hideValue? }  create
import { NextRequest, NextResponse } from 'next/server';
import { wantsService } from '@/lib/services';
import { listFailure, readJson, readVisibility, requireUser } from './_shared';

export async function GET(request: NextRequest) {
  const user = await requireUser(request);
  if ('response' in user) return user.response;

  const includeArchived = new URL(request.url).searchParams.get('includeArchived') === 'true';
  const result = await wantsService.listWantsLists(user.userId, { includeArchived });
  if (!result.success) {
    return NextResponse.json({ success: false, error: result.error }, { status: 500 });
  }
  return NextResponse.json({ success: true, data: result.data });
}

export async function POST(request: NextRequest) {
  const body = await readJson(request);
  const user = await requireUser(request, body);
  if ('response' in user) return user.response;

  if (typeof body.name !== 'string') {
    return NextResponse.json({ success: false, error: 'A wants list needs a name' }, { status: 400 });
  }

  const visibility = readVisibility(body);
  if (!visibility.ok) return visibility.response;

  const result = await wantsService.createWantsList(user.userId, {
    name: body.name,
    description: typeof body.description === 'string' ? body.description : undefined,
    ...(visibility.value ? { visibility: visibility.value } : {}),
    ...(typeof body.hideValue === 'boolean' ? { hideValue: body.hideValue } : {}),
  });
  if (!result.success) return listFailure(result.error);

  return NextResponse.json({ success: true, data: result.data }, { status: 201 });
}
