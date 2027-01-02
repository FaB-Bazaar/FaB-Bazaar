"use client";

// The event details of a tournament report — date, location and an optional
// store from our store pages. Used on the create page and in the editors'
// "Event Details" section. Everything is optional.

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Loader2, Store, X } from 'lucide-react';
import { locationsClient } from '@/lib/client';
import type { EventInfo } from '@/lib/articles/event-info';

interface StoreResult {
  id: string;
  name: string;
  addressCity?: string | null;
  addressState?: string | null;
  addressCountry?: string | null;
}

const placeOf = (s: StoreResult) => [s.addressCity, s.addressState || s.addressCountry].filter(Boolean).join(', ');

interface EventInfoFieldsProps {
  value: Partial<EventInfo>;
  onChange: (updates: Partial<EventInfo>) => void;
}

export function EventInfoFields({ value, onChange }: EventInfoFieldsProps) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StoreResult[] | null>(null);
  const [searching, setSearching] = useState(false);

  // Store search, debounced.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults(null); return; }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const res = await locationsClient.browseLocations({ search: q, category: 'store' } as any, { limit: 8 });
      if (cancelled) return;
      setResults(res.success ? (res.data.locations as StoreResult[]) : []);
      setSearching(false);
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  const pickStore = (store: StoreResult) => {
    // The store's town fills the location when the writer left it blank.
    onChange({
      storeId: store.id,
      storeName: store.name,
      ...(value.location?.trim() ? {} : { location: placeOf(store) }),
    });
    setQuery('');
    setResults(null);
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="event-info-fields">
      <div>
        <Label htmlFor={`${id}-date`}>Date</Label>
        <Input
          id={`${id}-date`}
          type="date"
          value={value.date ?? ''}
          onChange={(e) => onChange({ date: e.target.value })}
          className="mt-1"
        />
      </div>
      <div>
        <Label htmlFor={`${id}-location`}>Location</Label>
        <Input
          id={`${id}-location`}
          value={value.location ?? ''}
          onChange={(e) => onChange({ location: e.target.value })}
          placeholder="e.g. Atlanta, GA"
          className="mt-1"
        />
      </div>

      <div className="sm:col-span-2">
        <Label htmlFor={`${id}-store`}>
          Store <span className="text-muted-foreground text-sm font-normal">(optional)</span>
        </Label>
        {value.storeName ? (
          <div className="mt-1 flex items-center gap-2 rounded-md border px-3 py-2" data-testid="event-store-picked">
            <Store className="h-4 w-4 flex-none text-muted-foreground" aria-hidden />
            {value.storeId ? (
              <Link href={`/stores/${value.storeId}`} target="_blank" className="min-w-0 truncate text-sm font-medium hover:underline">
                {value.storeName}
              </Link>
            ) : (
              <span className="min-w-0 truncate text-sm font-medium">{value.storeName}</span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ml-auto h-7 w-7"
              aria-label="Remove the store"
              onClick={() => onChange({ storeId: '', storeName: '' })}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="relative mt-1">
            <Input
              id={`${id}-store`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search stores by name"
              autoComplete="off"
            />
            {searching && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-muted-foreground" aria-label="Searching" />}
            {results && (
              <ul className="mt-1 max-h-64 overflow-y-auto rounded-md border bg-background" aria-label="Stores found">
                {results.length === 0 && !searching && (
                  <li className="px-3 py-2 text-sm text-muted-foreground">
                    No store by that name. You can leave this blank and just write the location.
                  </li>
                )}
                {results.map((store) => (
                  <li key={store.id}>
                    <button
                      type="button"
                      onClick={() => pickStore(store)}
                      className="flex w-full flex-wrap items-baseline gap-x-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="font-medium">{store.name}</span>
                      {placeOf(store) && <span className="text-xs text-muted-foreground">{placeOf(store)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The "Event Details" section in the article editors. */
export function EventInfoSectionEditor({ section, onChange }: { section: Partial<EventInfo>; onChange: (updates: Partial<EventInfo>) => void }) {
  return (
    <div className="rounded-md border bg-muted/20 p-4">
      <EventInfoFields value={section} onChange={onChange} />
    </div>
  );
}
