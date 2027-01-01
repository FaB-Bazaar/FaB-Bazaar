import { NextRequest, NextResponse } from 'next/server';
import { comboService } from '@/lib/services';
import { toPublicCombo } from '@/lib/combos/public-combo';
import { resolveComboActor } from '@/app/api/combos/_auth';
import { comboErrorStatus, loadOwnGame, snapshotTurn } from '@/app/api/combos/_game';

/**
 * GET /api/combos — the public combo library.
 *   ?card=<card_unique_id>   combos that include the card (&key=1: only where it is a key card)
 *   ?hero=<hero id>          combos played by that hero
 *   ?q=<text>                words in the title or in a card's name
 *   ?limit=&offset=          paging
 */
export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams;
  const number = (name: string) => {
    const raw = params.get(name);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const result = await comboService.listCombos({
    cardUniqueId: params.get('card') || undefined,
    keyOnly: params.get('key') === '1' || undefined,
    heroId: params.get('hero') || undefined,
    q: params.get('q') || undefined,
    limit: number('limit'),
    offset: number('offset'),
  });
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }
  return NextResponse.json({
    success: true,
    data: { items: result.data.items.map((combo) => toPublicCombo(combo, null)), total: result.data.total },
  });
}

/**
 * POST /api/combos — save one turn of the caller's own game as a combo.
 * Body: { deckId, resultId, turn, title, description?, captions? }.
 * The turn is read from the game record here; nothing describing the turn is
 * taken from the request.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const gate = await resolveComboActor(request, body);
  if (!gate.ok) return gate.response;

  const { deckId, resultId, turn, title, description, captions } = body ?? {};
  if (typeof deckId !== 'string' || !deckId || typeof resultId !== 'string' || !resultId) {
    return NextResponse.json({ error: 'Pick a deck and a game' }, { status: 400 });
  }
  if (!Number.isInteger(turn)) {
    return NextResponse.json({ error: 'Pick a turn' }, { status: 400 });
  }
  if (typeof title !== 'string' || !title.trim()) {
    return NextResponse.json({ error: 'A combo needs a title' }, { status: 400 });
  }

  const game = await loadOwnGame(gate.actor.userId, deckId, resultId);
  if (!game.ok) return game.response;
  const built = await snapshotTurn(game.payload, turn, game.deckName);
  if (!built.ok) return built.response;

  const result = await comboService.createCombo({
    authorId: gate.actor.userId,
    title,
    description,
    captions,
    snapshot: built.snapshot,
    sourceResultId: resultId,
    sourceTurn: turn,
  });
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: comboErrorStatus(result.code) });
  }
  return NextResponse.json({ success: true, data: toPublicCombo(result.data, gate.actor) }, { status: 201 });
}
