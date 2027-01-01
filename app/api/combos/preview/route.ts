import { NextRequest, NextResponse } from 'next/server';
import { comboTurnOptions } from '@/lib/combos/public-combo';
import { resolveComboActor } from '@/app/api/combos/_auth';
import { loadOwnGame, snapshotTurn } from '@/app/api/combos/_game';

/**
 * GET /api/combos/preview?deckId=&resultId=[&turn=] — for the "new combo" form.
 * Without a turn: the turns of that game a combo can be made from.
 * With one: the turn as it would be saved. Saves nothing.
 */
export async function GET(request: NextRequest) {
  const gate = await resolveComboActor(request);
  if (!gate.ok) return gate.response;

  const params = new URL(request.url).searchParams;
  const deckId = params.get('deckId');
  const resultId = params.get('resultId');
  if (!deckId || !resultId) {
    return NextResponse.json({ error: 'Pick a deck and a game' }, { status: 400 });
  }

  const game = await loadOwnGame(gate.actor.userId, deckId, resultId);
  if (!game.ok) return game.response;

  const turns = comboTurnOptions(game.payload);
  const turnParam = params.get('turn');
  if (turnParam === null) {
    return NextResponse.json({ success: true, data: { turns } });
  }
  const turn = Number(turnParam);
  if (!Number.isInteger(turn)) {
    return NextResponse.json({ error: 'Pick a turn' }, { status: 400 });
  }
  const built = await snapshotTurn(game.payload, turn, game.deckName);
  if (!built.ok) return built.response;
  return NextResponse.json({ success: true, data: { turns, snapshot: built.snapshot } });
}
