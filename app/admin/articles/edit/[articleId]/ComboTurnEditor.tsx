"use client";

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { createSafeInnerHTML } from '@/lib/sanitize-html';
import { comboTurnBlockAttrs, type ComboStep, type ComboTurnSnapshot } from '@/lib/articles/combo-turn';
import { autoCaption, KIND_LABEL } from '../../../../../web-components/src/utils/combo-turn-timeline';

interface ComboTurnSection {
  heading?: string;
  captions?: string[];
  snapshot?: ComboTurnSnapshot & { takenAt?: string; deckName?: string };
}

interface ComboTurnEditorProps {
  section: ComboTurnSection;
  onChange: (updates: Partial<ComboTurnSection>) => void;
}

const OUTCOME = { hit: 'Hit', 'no-hit': 'No hit', lethal: 'Game ends' } as const;

function stepSummary(step: ComboStep): string {
  const bits = [KIND_LABEL[step.kind] ?? step.kind];
  if (step.outcome) bits.push(OUTCOME[step.outcome]);
  if (step.pitched.length) bits.push(`pitched ${step.pitched.map((p) => p.name).join(', ')}`);
  return bits.join(' · ');
}

/**
 * Edits a combo-turn section's heading and per-step captions. The turn itself
 * (cards, order, hits) is frozen from the game log and can't be edited here;
 * an empty caption falls back to the automatic one shown as the placeholder.
 */
export function ComboTurnEditor({ section, onChange }: ComboTurnEditorProps) {
  const [showPreview, setShowPreview] = useState(false);
  const s = section.snapshot;
  if (!s?.steps?.length) {
    return <p className="text-sm text-gray-600 dark:text-gray-400">This combo turn has no saved game data.</p>;
  }

  const captions = s.steps.map((_, i) => section.captions?.[i] ?? '');
  const setCaption = (i: number, value: string) => {
    const next = [...captions];
    next[i] = value;
    while (next.length && !next[next.length - 1]) next.pop(); // keep the stored list tidy
    onChange({ captions: next });
  };

  const defaultHeading = `Turn ${s.turn} vs ${s.opponent.name}`;
  const life = s.opponentLife.start != null && s.opponentLife.end != null
    ? `${s.opponent.name.split(',')[0]} ${s.opponentLife.start} → ${s.opponentLife.end}` : null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {[s.deckName, s.result === 'win' ? 'Win' : 'Loss', life, s.damage.dealt != null ? `${s.damage.dealt} dealt` : null, s.takenAt ? `saved ${s.takenAt}` : null]
          .filter(Boolean).join(' · ')}
      </p>

      <div className="space-y-1">
        <Label htmlFor="combo-turn-heading">Heading</Label>
        <Input
          id="combo-turn-heading"
          value={section.heading ?? ''}
          placeholder={defaultHeading}
          onChange={(e) => onChange({ heading: e.target.value })}
        />
      </div>

      <ol className="space-y-3" aria-label="Steps">
        {s.steps.map((step, i) => (
          <li key={i} className="flex gap-3">
            {step.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={step.imageUrl} alt=""  className="w-10 h-14 rounded object-cover flex-none" />
            ) : (
              <div className="w-10 h-14 rounded bg-gray-200 dark:bg-gray-700 flex-none" />
            )}
            <div className="flex-1 min-w-0 space-y-1">
              <Label htmlFor={`combo-turn-caption-${i}`} className="text-sm">
                <span className="text-gray-500 dark:text-gray-400 tabular-nums">Step {i + 1}</span>{' '}
                <span className="font-semibold">{step.name}</span>{' '}
                <span className="text-gray-500 dark:text-gray-400 font-normal">{stepSummary(step)}</span>
              </Label>
              <Textarea
                id={`combo-turn-caption-${i}`}
                rows={2}
                value={captions[i]}
                placeholder={autoCaption(step)}
                onChange={(e) => setCaption(i, e.target.value)}
              />
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Leave a caption empty to use the automatic one shown in grey. The cards, their order and the hits come from the game log and can&apos;t be changed here.
      </p>

      <Button type="button" variant="outline" size="sm" onClick={() => setShowPreview((v) => !v)}>
        {showPreview ? 'Hide preview' : 'Show preview'}
      </Button>
      {showPreview && (
        <div
          data-testid="combo-turn-preview"
          dangerouslySetInnerHTML={createSafeInnerHTML('fab-combo-turn', comboTurnBlockAttrs(section))}
        />
      )}
    </div>
  );
}
