import type { RawGamePayload } from '@/lib/talishar/analyzeGame';
import type { Combo } from '@/lib/services/postgres/combo/PostgresComboService';
import { displayUsername } from '@/lib/utils/display-username';
import { canDeleteCombo, canEditCombo, type ComboActor } from './combo-rules';

/**
 * A combo as the API and pages hand it out: the author by display name (never
 * the internal user id), dates as text, and what the viewer may do with it.
 */
export type PublicCombo = Omit<Combo, 'authorId' | 'authorUsername' | 'createdAt' | 'updatedAt'> & {
  author: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
};

export function toPublicCombo(combo: Combo, viewer: ComboActor | null): PublicCombo {
  const { authorId, authorUsername, createdAt, updatedAt, ...rest } = combo;
  return {
    ...rest,
    author: authorUsername ? displayUsername(authorUsername) : null,
    createdAt: new Date(createdAt).toISOString(),
    updatedAt: new Date(updatedAt).toISOString(),
    canEdit: viewer ? canEditCombo(viewer, { authorId }) : false,
    canDelete: viewer ? canDeleteCombo(viewer) : false,
  };
}

export interface ComboTurnOption {
  turn: number;
  /** Cards the player played, activated or attacked with on that turn. */
  plays: number;
}

/** The turns of a game a combo can be made from: those with plays by the player. */
export function comboTurnOptions(payload: RawGamePayload): ComboTurnOption[] {
  const log = (payload?.self?.turnLog ?? []) as Array<[number, string, string]>;
  const plays = new Map<number, number>();
  for (const [turn, , code] of log) {
    if (code === 'M' || code === 'INSTANT') plays.set(turn, (plays.get(turn) ?? 0) + 1);
  }
  return [...plays.entries()].sort((a, b) => a[0] - b[0]).map(([turn, count]) => ({ turn, plays: count }));
}
