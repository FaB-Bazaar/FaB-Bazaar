"use client";

// Sits under one text box. A "Link cards" button finds the card names in THAT
// box (plain name matching on the server, no AI) and turns them into links;
// the links are then listed so the writer can fix what one points at without
// editing the tag by hand: switch pitch (a bare "Zipper Hit" could be any of
// three), pick another printing, or remove a link that should not be one.

import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Loader2, Link2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sortPrintings } from '@/lib/fab-constants';
import { getPrintingLabel } from '@/components/deck/editor/PrintingSelectorDialog';
import { articlesClient } from '@/lib/client';
import { listInlineCardLinks, replaceInlineCardPrinting, removeInlineCardLink, setInlineCardPitch } from '@/lib/articles/inline-card-links';

interface PrintingInfo {
  printing_id: string;
  card_unique_id: string;
  name: string;
  pitch: number | null;
  image_url: string | null;
}

interface PitchOption {
  pitch: number;
  printingId: string;
}

const PITCHES: Record<number, { name: string; dot: string }> = {
  1: { name: 'Red', dot: 'bg-red-500' },
  2: { name: 'Yellow', dot: 'bg-yellow-400' },
  3: { name: 'Blue', dot: 'bg-blue-500' },
};

// Module-level caches — survive remounts, cleared on page navigation.
const printingCache = new Map<string, PrintingInfo | null>();
const pitchCache = new Map<string, PitchOption[]>(); // by lowercase card name

async function loadPrintings(ids: string[]): Promise<void> {
  const res = await fetch(`/api/printings/search?printingIds=${encodeURIComponent(ids.join(','))}&show=all&limit=${ids.length}`);
  const found: any[] = res.ok ? (await res.json())?.data?.printings ?? [] : [];
  for (const id of ids) printingCache.set(id, null);
  for (const p of found) {
    printingCache.set(p.printing_id, {
      printing_id: p.printing_id,
      card_unique_id: p.card_unique_id,
      name: p.name,
      pitch: p.pitch ?? null,
      image_url: p.image_url ?? null,
    });
  }
}

/** The other pitches of a card: same exact name, one entry per pitch. */
async function loadPitches(name: string): Promise<void> {
  const res = await fetch(`/api/printings/search?name=${encodeURIComponent(name)}&exact=true&groupByCard=true&frontFaceOnly=true&limit=10`);
  const found: any[] = res.ok ? (await res.json())?.data?.printings ?? [] : [];
  const options = found
    .filter((p) => (p.name ?? '').toLowerCase() === name.toLowerCase() && PITCHES[p.pitch])
    .map((p) => ({ pitch: p.pitch as number, printingId: p.printing_id as string }))
    .sort((a, b) => a.pitch - b.pitch);
  pitchCache.set(name.toLowerCase(), options);
}

interface LinkedCardsProps {
  value: string;
  onChange: (newValue: string) => void;
  className?: string;
}

export function LinkedCards({ value, onChange, className }: LinkedCardsProps) {
  const links = useMemo(() => listInlineCardLinks(value), [value]);
  const [, setLoaded] = useState(0); // bumps when a cache fills
  const [choosing, setChoosing] = useState<number | null>(null); // link position with the printing dialog open
  const [linking, setLinking] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  const linkCards = async () => {
    setLinking(true);
    setNote(null);
    try {
      const result = await articlesClient.linkCardsInTexts([value]);
      if (!result.success) throw new Error(result.error);
      const { linked } = result.data;
      if (linked > 0) onChange(result.data.texts[0]);
      setNote({ text: linked > 0 ? `Linked ${linked} card ${linked === 1 ? 'name' : 'names'}` : 'No new card names found' });
    } catch (error: any) {
      setNote({ text: error?.message || 'Could not link cards', error: true });
    } finally {
      setLinking(false);
    }
  };

  const idsKey = [...new Set(links.map((l) => l.printingId))].join(',');
  useEffect(() => {
    const missing = idsKey.split(',').filter((id) => id && !printingCache.has(id));
    let cancelled = false;
    (async () => {
      try {
        if (missing.length) await loadPrintings(missing);
        const names = new Set<string>();
        for (const id of idsKey.split(',')) {
          const info = printingCache.get(id);
          if (info && !pitchCache.has(info.name.toLowerCase())) names.add(info.name);
        }
        await Promise.all([...names].map(loadPitches));
      } catch {
        // No card details — the list still shows each link's words
      }
      if (!cancelled) setLoaded((n) => n + 1);
    })();
    return () => { cancelled = true; };
  }, [idsKey]);

  const choosingLink = choosing !== null ? links[choosing] : undefined;
  const choosingInfo = choosingLink ? printingCache.get(choosingLink.printingId) : undefined;

  return (
    <div className={className} data-testid="link-cards-box">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={linkCards}
          disabled={linking || !value.trim()}
          title="Finds card names in this box and turns them into card links"
        >
          {linking ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Link2 className="h-3 w-3 mr-1" />}
          Link cards
        </Button>
        {note && (
          <span role="status" className={cn('text-xs', note.error ? 'text-destructive' : 'text-muted-foreground')}>
            {note.text}
          </span>
        )}
      </div>

      {links.length > 0 && (
      <div className="mt-2 rounded-md border bg-muted/20 p-2" data-testid="linked-cards">
      <p className="text-xs font-medium text-muted-foreground mb-1">
        Linked cards — check the pitch and printing
      </p>
      <ul className="space-y-1">
        {links.map((link, index) => {
          const info = printingCache.get(link.printingId);
          const pitches = info ? pitchCache.get(info.name.toLowerCase()) ?? [] : [];
          return (
            <li key={index} className="flex flex-wrap items-center gap-2 text-sm" data-testid="linked-card">
              {info?.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={info.image_url} alt="" className="h-10 w-7 flex-none rounded object-cover" />
              ) : (
                <span className="h-10 w-7 flex-none rounded bg-muted" aria-hidden />
              )}
              <span className="min-w-0">
                <span className="font-medium">{link.label}</span>
                {info === null && <span className="text-destructive"> — card not found</span>}
                {info && info.name.toLowerCase() !== link.label.toLowerCase() && (
                  <span className="text-muted-foreground"> → {info.name}</span>
                )}
              </span>
              {pitches.length > 1 && (
                <span role="radiogroup" aria-label={`Pitch for ${link.label}`} className="flex gap-1">
                  {pitches.map((option) => {
                    const selected = info?.pitch === option.pitch;
                    return (
                      <button
                        key={option.pitch}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={PITCHES[option.pitch].name}
                        title={PITCHES[option.pitch].name}
                        onClick={() => { if (!selected) onChange(setInlineCardPitch(value, index, option.printingId, option.pitch)); }}
                        className={cn(
                          'flex h-7 w-7 items-center justify-center rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          selected ? 'border-foreground' : 'border-transparent opacity-50 hover:opacity-100',
                        )}
                      >
                        <span className={cn('h-4 w-4 rounded-full', PITCHES[option.pitch].dot)} aria-hidden />
                      </button>
                    );
                  })}
                </span>
              )}
              {info && (
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setChoosing(index)}>
                  Change printing
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                aria-label={`Remove the link on ${link.label}`}
                onClick={() => onChange(removeInlineCardLink(value, index))}
              >
                Remove link
              </Button>
            </li>
          );
        })}
      </ul>
      </div>
      )}

      {choosingLink && choosingInfo && (
        <PrintingDialog
          card={choosingInfo}
          label={choosingLink.label}
          onClose={() => setChoosing(null)}
          onPick={(printingId) => {
            onChange(replaceInlineCardPrinting(value, choosing!, printingId));
            setChoosing(null);
          }}
        />
      )}
    </div>
  );
}

function PrintingDialog({ card, label, onClose, onPick }: {
  card: PrintingInfo;
  label: string;
  onClose: () => void;
  onPick: (printingId: string) => void;
}) {
  const [printings, setPrintings] = useState<any[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await (await fetch(`/api/printings/search?cardUniqueId=${encodeURIComponent(card.card_unique_id)}&limit=100&show=browse_bulk`)).json();
        if (!cancelled) setPrintings(sortPrintings((res?.data?.printings ?? []).filter((p: any) => p.image_url)));
      } catch {
        if (!cancelled) setPrintings([]);
      }
    })();
    return () => { cancelled = true; };
  }, [card.card_unique_id]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {card.name}{card.pitch && PITCHES[card.pitch] ? ` (${PITCHES[card.pitch].name.toLowerCase()})` : ''}
          </DialogTitle>
          <DialogDescription>Pick the printing readers see for “{label}”.</DialogDescription>
        </DialogHeader>
        {printings === null && (
          <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading printings" /></div>
        )}
        {printings?.length === 0 && <p className="text-sm text-muted-foreground">No printings found.</p>}
        {printings && printings.length > 0 && (
          <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3" aria-label="Printings">
            {printings.map((p) => {
              const printingLabel = `${getPrintingLabel(p)}${p.language && p.language !== 'en' ? ` ${p.language.toUpperCase()}` : ''}`;
              const selected = p.printing_id === card.printing_id;
              return (
                <li key={p.printing_id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    aria-label={printingLabel}
                    onClick={() => onPick(p.printing_id)}
                    className={cn(
                      'w-full rounded-md p-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected ? 'ring-2 ring-primary' : 'hover:ring-2 hover:ring-border',
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.image_url} alt="" className="w-full aspect-[5/7] rounded object-cover" />
                    <span className="block mt-1 text-xs text-muted-foreground">{printingLabel}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
