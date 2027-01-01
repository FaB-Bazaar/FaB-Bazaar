import { NextResponse } from 'next/server';
import { comboService, deckService, gameResultsService } from '@/lib/services';
import { buildComboTurn, comboTurnCardIds } from '@/lib/articles/combo-turn';
import type { FrozenComboTurn } from '@/lib/articles/combo-turn-snapshot';
import type { RawGamePayload } from '@/lib/talishar/analyzeGame';

type OwnGame =
  | { ok: true; payload: RawGamePayload; deckName: string }
  | { ok: false; response: NextResponse };

const refuse = (error: string, status: number): OwnGame => ({
  ok: false,
  response: NextResponse.json({ error }, { status }),
});

/**
 * One of the caller's own recorded games. Same rule as the game deep-dive
 * route: the deck's owner or a co-owner, nobody else (the record carries the
 * opponent's turns too).
 */
export async function loadOwnGame(userId: string, deckPublicId: string, resultId: string): Promise<OwnGame> {
  const deck = await deckService.findByPublicId(deckPublicId, userId);
  if (!deck.success || !deck.data) return refuse('Deck not found', 404);
  const isCoOwner = (deck.data.coOwners ?? []).includes(userId);
  if (deck.data.userId?.toString() !== userId && !isCoOwner) {
    return refuse('You can only make combos from your own games', 403);
  }
  const game = await gameResultsService.getRawGamePayload(resultId, deck.data._id as string);
  if (!game.success) return refuse(game.error, 500);
  if (!game.data) return refuse('This game has no turn-by-turn record to build a combo from', 422);
  return { ok: true, payload: game.data as unknown as RawGamePayload, deckName: deck.data.name };
}

/** The turn as it is saved: built from the game record, never from the browser. */
export async function snapshotTurn(
  payload: RawGamePayload,
  turn: number,
  deckName: string,
  now: Date = new Date(),
): Promise<{ ok: true; snapshot: FrozenComboTurn } | { ok: false; response: NextResponse }> {
  try {
    const cards = await comboService.lookupLoggedCards(comboTurnCardIds(payload, turn));
    const built = buildComboTurn(payload, turn, cards);
    return { ok: true, snapshot: { ...built, takenAt: now.toISOString().slice(0, 10), deckName } };
  } catch (error) {
    // buildComboTurn throws for a turn the player made no plays on, naming the turns that have some.
    const message = error instanceof Error ? error.message : 'Could not read that turn';
    return { ok: false, response: NextResponse.json({ error: message }, { status: 400 }) };
  }
}

const STATUS: Record<string, number> = { forbidden: 403, not_found: 404, invalid: 400 };

/** HTTP status for a refused combo service call. */
export const comboErrorStatus = (code: string | undefined): number => STATUS[code ?? ''] ?? 500;
