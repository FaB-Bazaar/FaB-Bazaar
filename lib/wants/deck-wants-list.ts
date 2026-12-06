/**
 * "Make a wants list from this deck's missing cards": what to call the list,
 * and not making a second one for the same deck. Pure.
 */

interface ListRef {
  id: string;
  name: string;
}

const MAX_NAME = 60;

export type DeckWantsListPlan<T> =
  | { kind: 'create'; name: string }
  /** The user already has a list named after this deck — point at it instead. */
  | { kind: 'exists'; list: T };

export function planDeckWantsList<T extends ListRef>(deckName: string, lists: T[]): DeckWantsListPlan<T> {
  const name = (deckName ?? '').trim().slice(0, MAX_NAME).trim() || 'Deck wants';
  const existing = lists.find((l) => l.name.trim().toLowerCase() === name.toLowerCase());
  return existing ? { kind: 'exists', list: existing } : { kind: 'create', name };
}
