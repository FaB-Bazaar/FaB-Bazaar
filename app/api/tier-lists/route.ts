// /api/tier-lists — the signed-in player's own tier lists (named rankings of
// heroes that My Results compares their record against).
//   GET   every list, oldest first, plus how to show each hero in them
//   POST  { name, format?, tiers?: [{ label, color?, heroes: [name or id] }] }
//         Hero names are matched to the roster; a list with a hero that
//         cannot be placed is refused (400) with every problem named.
import { NextRequest, NextResponse } from 'next/server';
import { tierListService } from '@/lib/services';
import { describeHeroesForDisplay } from '../results/_heroes';
import { readJson, requireUser, tierListFailure } from './_shared';

export async function GET(request: NextRequest) {
  const user = await requireUser(request);
  if ('response' in user) return user.response;

  const result = await tierListService.listTierLists(user.userId);
  if (!result.success) return tierListFailure(result);

  const heroes = await describeHeroesForDisplay(
    result.data.flatMap((list) => list.tiers.flatMap((tier) => tier.heroes)),
  );
  return NextResponse.json({ success: true, data: { lists: result.data, heroes } });
}

export async function POST(request: NextRequest) {
  const body = await readJson(request);
  const user = await requireUser(request, body);
  if ('response' in user) return user.response;

  const result = await tierListService.createTierList(user.userId, body);
  if (!result.success) return tierListFailure(result);
  return NextResponse.json({ success: true, data: result.data }, { status: 201 });
}
