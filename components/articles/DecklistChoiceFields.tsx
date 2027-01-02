"use client";

// The optional decklist on the tournament create form: one of the writer's
// FaB Bazaar decks, or a pasted link (Fabrary, or a FaB Bazaar deck link,
// which is taken as that deck). One or the other.

import { useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { parseDecklistInput } from '@/lib/articles/decklist-link';

export interface DecklistChoice {
  deckId: string; // a FaB Bazaar deck, or ''
  link: string; // what the writer pasted, or ''
}

export const EMPTY_DECKLIST_CHOICE: DecklistChoice = { deckId: '', link: '' };

/** The decklist block fields for what was chosen. */
export function decklistChoiceToSection(choice: DecklistChoice): { deckId?: string; exportUrl?: string } {
  if (choice.deckId) return { deckId: choice.deckId };
  const parsed = parseDecklistInput(choice.link);
  if (parsed.kind === 'deck') return { deckId: parsed.deckId };
  if (parsed.kind === 'link') return { exportUrl: parsed.url };
  return {};
}

interface UserDeck { publicId: string; name: string; heroName?: string; format?: string }

const NO_DECK = '__none__';

export function DecklistChoiceFields({ value, onChange }: { value: DecklistChoice; onChange: (choice: DecklistChoice) => void }) {
  const id = useId();
  const [decks, setDecks] = useState<UserDeck[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await (await fetch('/api/decks/user')).json();
        if (!cancelled) setDecks(result?.success && Array.isArray(result.decks) ? result.decks : []);
      } catch {
        if (!cancelled) setDecks([]);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const parsed = parseDecklistInput(value.link);

  return (
    <div data-testid="decklist-choice">
      <Label htmlFor={`${id}-deck`}>
        Decklist <span className="text-muted-foreground text-sm font-normal">(optional)</span>
      </Label>
      <div className="mt-1 grid gap-3 sm:grid-cols-2">
        <Select
          value={value.deckId || NO_DECK}
          onValueChange={(deckId) => onChange({ deckId: deckId === NO_DECK ? '' : deckId, link: '' })}
          disabled={decks === null}
        >
          <SelectTrigger id={`${id}-deck`} aria-label="One of your decks">
            <SelectValue placeholder={decks === null ? 'Loading your decks…' : 'One of your decks'} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_DECK}>{decks?.length === 0 ? 'You have no decks here yet' : 'One of your decks'}</SelectItem>
            {(decks ?? []).map((deck) => (
              <SelectItem key={deck.publicId} value={deck.publicId}>
                {deck.name}
                {deck.heroName ? ` — ${deck.heroName}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          aria-label="Or a link to the list"
          value={value.link}
          onChange={(e) => onChange({ deckId: '', link: e.target.value })}
          placeholder="or paste a link — e.g. a Fabrary list"
          autoComplete="off"
          inputMode="url"
        />
      </div>
      <p className={`text-xs mt-1 ${parsed.kind === 'invalid' ? 'text-destructive' : 'text-muted-foreground'}`} role={parsed.kind === 'invalid' ? 'alert' : undefined}>
        {parsed.kind === 'invalid' && 'That does not look like a link — paste the full address of the list.'}
        {parsed.kind === 'deck' && 'A FaB Bazaar deck: the article will show the full list.'}
        {parsed.kind === 'link' && 'The article will link to this list.'}
        {parsed.kind === 'none' && (value.deckId
          ? 'The article will show this deck\'s full list.'
          : 'Pick a deck to show its full list in the article, or paste a link to a list kept elsewhere.')}
      </p>
    </div>
  );
}
