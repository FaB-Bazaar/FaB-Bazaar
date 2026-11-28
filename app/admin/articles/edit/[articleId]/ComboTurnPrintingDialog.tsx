"use client";

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sortPrintings } from '@/lib/fab-constants';
import { getPrintingLabel } from '@/components/deck/editor/PrintingSelectorDialog';
import type { ComboPrintingChoice } from '@/lib/articles/combo-turn';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The log's card id (e.g. "nitro_mechanoidc"). */
  cardId: string;
  cardName: string;
  /** How many steps/pitches show this card — the choice applies to all of them. */
  uses: number;
  selectedPrintingId: string | null;
  onSelect: (choice: ComboPrintingChoice | null) => void;
}

/** Pick which printing (art, foiling, edition) a combo-turn card shows. */
export function ComboTurnPrintingDialog({ open, onOpenChange, cardId, cardName, uses, selectedPrintingId, onSelect }: Props) {
  const [printings, setPrintings] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        // Log ids carry state ("nitro_mechanoidc"); the POST lookup resolves them to the card.
        const lookup = await (await fetch('/api/cards/by-talishar-id', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [cardId] }),
        })).json();
        const cardUniqueId = lookup?.data?.[cardId]?.cardUniqueId;
        if (!cardUniqueId) throw new Error(`Couldn't find ${cardName} in the card database`);
        const res = await (await fetch(`/api/printings/search?cardUniqueId=${encodeURIComponent(cardUniqueId)}&limit=100&show=browse_bulk`)).json();
        if (cancelled) return;
        setPrintings(sortPrintings((res?.data?.printings ?? []).filter((p: any) => p.image_url)));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load printings');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, cardId, cardName]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Choose a printing: {cardName}</DialogTitle>
          <DialogDescription>
            {uses > 1 ? `Used for all ${uses} places ${cardName} shows up in this turn.` : `Shown for this step.`}
          </DialogDescription>
        </DialogHeader>

        {loading && <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading printings" /></div>}
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        {!loading && !error && (
          <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3" aria-label="Printings">
            {printings.map((p) => {
              const label = `${getPrintingLabel(p)}${p.language && p.language !== 'en' ? ` ${p.language.toUpperCase()}` : ''}`;
              const selected = p.printing_id === selectedPrintingId;
              return (
                <li key={p.printing_id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    aria-label={label}
                    onClick={() => { onSelect({ printingId: p.printing_id, imageUrl: p.image_url }); onOpenChange(false); }}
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

        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={() => { onSelect(null); onOpenChange(false); }} disabled={!selectedPrintingId}>
            Use the default printing
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
