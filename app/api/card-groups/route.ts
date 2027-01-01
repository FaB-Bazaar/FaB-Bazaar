import { NextRequest, NextResponse } from 'next/server';
import { cardGroupService } from '@/lib/services';
import { toPublicGroup } from '@/lib/card-groups/public-group';
import { comboViewerFromSession, resolveComboActor } from '@/app/api/combos/_auth';
import { comboErrorStatus } from '@/app/api/combos/_game';

const MEMBERS_SHOWN = 24;

/**
 * GET /api/card-groups — public.
 *   ?card=<card_unique_id>   the groups that card is in, each with its cards ("similar cards")
 *   (no card)                every group
 */
export async function GET(request: NextRequest) {
  const card = new URL(request.url).searchParams.get('card');
  const result = card
    ? await cardGroupService.listGroupsForCard(card, { memberLimit: MEMBERS_SHOWN })
    : await cardGroupService.listGroups({ memberLimit: MEMBERS_SHOWN });
  if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
  const viewer = await comboViewerFromSession();
  return NextResponse.json({ success: true, data: result.data.map((group) => toPublicGroup(group, viewer)) });
}

/**
 * POST /api/card-groups — a signed-in user saves a /tags search as a named
 * group. Body: { name, description?, query } where query is the /tags URL
 * query string. The cards are worked out here by running that search.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const gate = await resolveComboActor(request, body);
  if (!gate.ok) return gate.response;

  const result = await cardGroupService.createGroup({
    authorId: gate.actor.userId,
    name: body?.name,
    description: body?.description,
    query: typeof body?.query === 'string' ? body.query : '',
  });
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true, data: toPublicGroup(result.data, gate.actor) }, { status: 201 });
}
