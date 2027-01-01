"use client";

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import CardSearchDialog from '@/components/dialogs/cards/card-search-dialog';
import type { PublicCombo } from '@/lib/combos/public-combo';
import { COMBO_CAPTION_MAX, COMBO_DESCRIPTION_MAX, COMBO_TITLE_MAX } from '@/lib/combos/combo-rules';
import { autoCaption } from '../../../web-components/src/utils/combo-turn-timeline';

type FiledCard = PublicCombo['cards'][number];

/**
 * Title, notes, a caption per step, and the cards the combo is filed under
 * (add, remove, mark as key). One Save sends everything; the turn itself is
 * a record of the game and is not editable.
 */
export function EditComboForm({ combo }: { combo: PublicCombo }) {
  const router = useRouter();
  const uid = useId();
  const steps = combo.snapshot.steps;
  const [title, setTitle] = useState(combo.title);
  const [description, setDescription] = useState(combo.description ?? '');
  const [captions, setCaptions] = useState<string[]>(steps.map((_, i) => combo.captions[i] ?? ''));
  const [cards, setCards] = useState<FiledCard[]>(combo.cards);
  const [searchOpen, setSearchOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addCard = (selection: any) => {
    const printing = selection?.printing ?? {};
    const card = selection?.card ?? {};
    const cardUniqueId = printing.card_unique_id ?? card.card_unique_id;
    setSearchOpen(false);
    if (!cardUniqueId) {
      setError('That card could not be added');
      return;
    }
    setCards((prev) => prev.some((c) => c.cardUniqueId === cardUniqueId) ? prev : [...prev, {
      cardUniqueId,
      name: printing.display_name || card.display_name || card.name || 'Card',
      pitch: printing.pitch ?? card.pitch ?? null,
      imageUrl: printing.image_url ?? null,
      printingId: printing.printing_id ?? null,
      isKey: false,
    }]);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const trimmed = [...captions];
    while (trimmed.length && !trimmed[trimmed.length - 1].trim()) trimmed.pop();
    try {
      const res = await fetch(`/api/combos/${encodeURIComponent(combo.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          captions: trimmed,
          cards: cards.map((c) => ({ cardUniqueId: c.cardUniqueId, isKey: c.isKey })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save your changes');
      router.push(`/combos/${combo.id}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your changes');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-8">
      <div className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-title`}>Title</Label>
          <Input id={`${uid}-title`} value={title} maxLength={COMBO_TITLE_MAX} required onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-description`}>What makes it work</Label>
          <Textarea id={`${uid}-description`} rows={3} value={description} maxLength={COMBO_DESCRIPTION_MAX} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-xl font-semibold">Cards this combo is filed under</legend>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          People find the combo by these cards. Tick the two or three it is really about as key cards, and remove any that only happened to be pitched.
        </p>
        <ul className="space-y-2">
          {cards.map((card) => (
            <li key={card.cardUniqueId} className="flex items-center gap-3 rounded-md border border-gray-200 dark:border-gray-700 p-2">
              {card.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={card.imageUrl} alt="" className="w-10 h-14 rounded object-cover" />
              ) : (
                <span className="w-10 h-14 rounded bg-gray-200 dark:bg-gray-700" />
              )}
              <span className="flex-1 min-w-0 truncate font-medium">{card.name}</span>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={card.isKey}
                  onChange={(e) => setCards((prev) => prev.map((c) => c.cardUniqueId === card.cardUniqueId ? { ...c, isKey: e.target.checked } : c))}
                />
                Key card
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove ${card.name}`}
                onClick={() => setCards((prev) => prev.filter((c) => c.cardUniqueId !== card.cardUniqueId))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        {cards.length === 0 && <p className="text-sm text-gray-600 dark:text-gray-400">No cards yet, so nobody will find this combo by card.</p>}
        <Button type="button" variant="outline" size="sm" onClick={() => setSearchOpen(true)}>
          Add a card
        </Button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-xl font-semibold">Captions</legend>
        <p className="text-sm text-gray-600 dark:text-gray-400">Leave one empty to use the automatic caption shown in grey.</p>
        <ol className="space-y-3">
          {steps.map((step, i) => (
            <li key={i} className="space-y-1">
              <Label htmlFor={`${uid}-caption-${i}`} className="text-sm">
                <span className="tabular-nums text-gray-600 dark:text-gray-400">Step {i + 1}</span> <span className="font-semibold">{step.name}</span>
              </Label>
              <Textarea
                id={`${uid}-caption-${i}`}
                rows={2}
                maxLength={COMBO_CAPTION_MAX}
                value={captions[i]}
                placeholder={autoCaption(step)}
                onChange={(e) => setCaptions((prev) => prev.map((c, j) => (j === i ? e.target.value : c)))}
              />
            </li>
          ))}
        </ol>
      </fieldset>

      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saving || !title.trim()}>{saving ? 'Saving…' : 'Save changes'}</Button>
        <Button type="button" variant="ghost" onClick={() => router.push(`/combos/${combo.id}`)} disabled={saving}>Cancel</Button>
      </div>

      <CardSearchDialog open={searchOpen} onOpenChange={setSearchOpen} onSelectCard={addCard} />
    </form>
  );
}
