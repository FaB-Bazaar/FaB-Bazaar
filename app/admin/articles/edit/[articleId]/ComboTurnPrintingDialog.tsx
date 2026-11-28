"use client";

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sortPrintings } from '@/lib/fab-constants';
import { getPrintingLabel } from '@/components/deck/editor/PrintingSelectorDialog';
import type { ComboPrintingChoice, ComboStepCard } from '@/lib/articles/combo-turn';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stepNumber: number;
  /** The card the game log has on this step. */
  logged: { cardId: string; name: string };
  /** How many steps/pitches show the logged card — a printing choice applies to all of them. */
  uses: number;
  /** Printing chosen for the logged card, if any. */
  printingChoice: ComboPrintingChoice | null;
  /** Card swapped in on this step, if any. */
  stepCard: ComboStepCard | null;
  onChoosePrinting: (choice: ComboPrintingChoice | null) => void;
  onChooseStepCard: (card: ComboStepCard | null) => void;
}

type Browsing =
  | { kind: 'logged' }
  | { kind: 'other'; cardUniqueId: string; name: string; pitch: number | null };

const PITCH_DOT: Record<number, string> = { 1: 'bg-red-500', 2: 'bg-yellow-400', 3: 'bg-blue-500' };

/**
 * Pick what a combo-turn step shows: another printing of the logged card
 * (applies wherever that card appears), or a different card entirely plus
 * its printing (this step only).
 */
export function ComboTurnPrintingDialog({
  open, onOpenChange, stepNumber, logged, uses, printingChoice, stepCard, onChoosePrinting, onChooseStepCard,
}: Props) {
  const [browsing, setBrowsing] = useState<Browsing>(() => stepCard
    ? { kind: 'other', cardUniqueId: stepCard.cardUniqueId, name: stepCard.name, pitch: stepCard.pitch }
    : { kind: 'logged' });
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [printings, setPrintings] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Printings of whichever card is being browsed.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        let cardUniqueId: string | undefined;
        if (browsing.kind === 'other') cardUniqueId = browsing.cardUniqueId;
        else {
          // Log ids carry state ("nitro_mechanoidc"); the POST lookup resolves them to the card.
          const lookup = await (await fetch('/api/cards/by-talishar-id', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [logged.cardId] }),
          })).json();
          cardUniqueId = lookup?.data?.[logged.cardId]?.cardUniqueId;
        }
        if (!cardUniqueId) throw new Error(`Couldn't find ${browsing.kind === 'other' ? browsing.name : logged.name} in the card database`);
        const res = await (await fetch(`/api/printings/search?cardUniqueId=${encodeURIComponent(cardUniqueId)}&limit=100&show=browse_bulk`)).json();
        if (cancelled) return;
        setPrintings(sortPrintings((res?.data?.printings ?? []).filter((p: any) => p.image_url)));
      } catch (e) {
        if (!cancelled) { setPrintings([]); setError(e instanceof Error ? e.message : 'Could not load printings'); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, browsing, logged.cardId, logged.name]);

  // Card search (one row per card), debounced.
  useEffect(() => {
    if (!searching || query.trim().length < 2) { setResults([]); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await (await fetch(`/api/printings/search?name=${encodeURIComponent(query.trim())}&limit=12&groupByCard=true&frontFaceOnly=true`)).json();
        if (!cancelled) setResults(res?.data?.printings ?? []);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, searching]);

  const browsingName = browsing.kind === 'other' ? browsing.name : logged.name;
  const selectedId = browsing.kind === 'other'
    ? (stepCard?.cardUniqueId === browsing.cardUniqueId ? stepCard.printingId : null)
    : (stepCard ? null : printingChoice?.printingId ?? null);

  const pick = (p: any) => {
    if (browsing.kind === 'other') {
      onChooseStepCard({ cardUniqueId: browsing.cardUniqueId, name: browsing.name, pitch: browsing.pitch, printingId: p.printing_id, imageUrl: p.image_url });
    } else {
      onChooseStepCard(null);
      onChoosePrinting({ printingId: p.printing_id, imageUrl: p.image_url });
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Step {stepNumber}: {browsingName}</DialogTitle>
          <DialogDescription>
            {browsing.kind === 'other'
              ? `Shows ${browsing.name} on step ${stepNumber} instead of ${logged.name}. Pick a printing.`
              : uses > 1 ? `Pick a printing. Used for all ${uses} places ${logged.name} shows up in this turn.` : 'Pick a printing.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-gray-600 dark:text-gray-400">Card:</span>
            <span className="font-semibold">{browsingName}</span>
            {browsing.kind === 'other' && <span className="text-gray-500 dark:text-gray-400">(game log: {logged.name})</span>}
            {!searching && (
              <Button type="button" variant="outline" size="sm" onClick={() => setSearching(true)}>Change card</Button>
            )}
            {browsing.kind === 'other' && (
              <Button type="button" variant="ghost" size="sm" onClick={() => { setBrowsing({ kind: 'logged' }); setSearching(false); }}>
                Back to {logged.name}
              </Button>
            )}
          </div>

          {searching && (
            <div className="space-y-2">
              <Input
                autoFocus
                aria-label="Search for a card"
                placeholder="Search cards by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {results.length > 0 && (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1" aria-label="Card results">
                  {results.map((r) => (
                    <li key={r.card_unique_id}>
                      <button
                        type="button"
                        className="w-full flex items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500"
                        onClick={() => {
                          setBrowsing({ kind: 'other', cardUniqueId: r.card_unique_id, name: r.name, pitch: r.pitch ?? null });
                          setSearching(false);
                          setQuery('');
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {r.image_url ? <img src={r.image_url} alt="" className="w-7 h-10 rounded object-cover flex-none" /> : null}
                        {r.pitch ? <span className={cn('inline-block w-2 h-2 rounded-full flex-none', PITCH_DOT[r.pitch])} aria-hidden /> : null}
                        <span>{r.name}{r.pitch ? ` (${['', 'red', 'yellow', 'blue'][r.pitch]})` : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {loading && <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading printings" /></div>}
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        {!loading && !error && (
          <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3" aria-label="Printings">
            {printings.map((p) => {
              const label = `${getPrintingLabel(p)}${p.language && p.language !== 'en' ? ` ${p.language.toUpperCase()}` : ''}`;
              const selected = p.printing_id === selectedId;
              return (
                <li key={p.printing_id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    aria-label={label}
                    onClick={() => pick(p)}
                    className={cn(
                      'w-full rounded-md p-1 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500',
                      selected ? 'ring-2 ring-orange-500' : 'hover:ring-2 hover:ring-gray-300 dark:hover:ring-gray-600',
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.image_url} alt="" className="w-full aspect-[5/7] rounded object-cover" />
                    <span className="block mt-1 text-xs text-gray-600 dark:text-gray-400">{label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {stepCard && (
            <Button type="button" variant="outline" size="sm" onClick={() => { onChooseStepCard(null); onOpenChange(false); }}>
              Use the logged card ({logged.name})
            </Button>
          )}
          {browsing.kind === 'logged' && (
            <Button type="button" variant="outline" size="sm" onClick={() => { onChoosePrinting(null); onOpenChange(false); }} disabled={!printingChoice}>
              Use the default printing
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
