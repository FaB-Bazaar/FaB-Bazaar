"use client";

import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { createSafeInnerHTML } from '@/lib/sanitize-html';
import { comboTurnBlockAttrs, applyPrintingChoices, applyStepCards, type ComboStep, type ComboTurnSnapshot, type ComboPrintingChoices, type ComboStepCards, type ComboStepCard } from '@/lib/articles/combo-turn';
import { ComboTurnPrintingDialog } from './ComboTurnPrintingDialog';
import { autoCaption, KIND_LABEL } from '../../../../../web-components/src/utils/combo-turn-timeline';

interface ComboTurnSection {
  heading?: string;
  captions?: string[];
  snapshot?: ComboTurnSnapshot & { takenAt?: string; deckName?: string };
  /** Author's printing per log card id; applied at render, snapshot untouched. */
  printings?: ComboPrintingChoices;
  /** Card swapped in per step index; applied at render, snapshot untouched. */
  stepCards?: ComboStepCards;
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
 * Edits a combo-turn section's heading, per-step captions, which printing
 * each card shows, and (per step) a different card altogether. The logged
 * turn stays frozen; choices are stored beside it and applied at render.
 * An empty caption falls back to the automatic one (the placeholder).
 */
export function ComboTurnEditor({ section, onChange }: ComboTurnEditorProps) {
  const [showPreview, setShowPreview] = useState(false);
  const [picker, setPicker] = useState<number | null>(null); // step index
  const uid = useId(); // an article can hold several combo turns: keep label/field ids unique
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

  const shown = applyStepCards(applyPrintingChoices(s, section.printings), section.stepCards).steps;
  const uses = (cardId: string) => s.steps.reduce(
    (n, st) => n + (st.cardId === cardId ? 1 : 0) + st.pitched.filter((p) => p.cardId === cardId).length, 0);
  const choosePrinting = (cardId: string, choice: ComboPrintingChoices[string] | null) => {
    const next = { ...(section.printings ?? {}) };
    if (choice) next[cardId] = choice;
    else delete next[cardId];
    onChange({ printings: next });
  };
  const chooseStepCard = (i: number, card: ComboStepCard | null) => {
    const next = { ...(section.stepCards ?? {}) };
    if (card) next[String(i)] = card;
    else delete next[String(i)];
    onChange({ stepCards: next });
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
        <Label htmlFor={`${uid}-heading`}>Heading</Label>
        <Input
          id={`${uid}-heading`}
          value={section.heading ?? ''}
          placeholder={defaultHeading}
          onChange={(e) => onChange({ heading: e.target.value })}
        />
      </div>

      <ol className="space-y-3" aria-label="Steps">
        {s.steps.map((step, i) => (
          <li key={i} className="flex gap-3">
            <button
              type="button"
              onClick={() => setPicker(i)}
              aria-label={`Change card or printing for step ${i + 1}: ${shown[i].name}`}
              title="Change card or printing"
              className="flex-none w-12 text-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 group"
            >
              {shown[i].imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shown[i].imageUrl!} alt="" className="w-12 h-[67px] rounded object-cover group-hover:ring-2 group-hover:ring-orange-500" />
              ) : (
                <div className="w-12 h-[67px] rounded bg-gray-200 dark:bg-gray-700" />
              )}
              <span className="block mt-0.5 text-[10px] leading-tight text-gray-500 dark:text-gray-400 group-hover:text-orange-600">
                {section.stepCards?.[String(i)] || section.printings?.[step.cardId] ? 'Changed' : 'Change'}
              </span>
            </button>
            <div className="flex-1 min-w-0 space-y-1">
              <Label htmlFor={`${uid}-caption-${i}`} className="text-sm">
                <span className="text-gray-500 dark:text-gray-400 tabular-nums">Step {i + 1}</span>{' '}
                <span className="font-semibold">{shown[i].name}</span>{' '}
                {shown[i].name !== step.name && <span className="text-gray-500 dark:text-gray-400 font-normal">(game log: {step.name}){' '}</span>}
                <span className="text-gray-500 dark:text-gray-400 font-normal">{stepSummary(step)}</span>
              </Label>
              <Textarea
                id={`${uid}-caption-${i}`}
                rows={2}
                value={captions[i]}
                placeholder={autoCaption(shown[i])}
                onChange={(e) => setCaption(i, e.target.value)}
              />
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Leave a caption empty to use the automatic one shown in grey. Click a card to pick another printing of it, or to show a different card on that step. The order and the hits come from the game log.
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

      {picker !== null && (
        <ComboTurnPrintingDialog
          key={picker}
          open
          onOpenChange={(open) => { if (!open) setPicker(null); }}
          stepNumber={picker + 1}
          logged={{ cardId: s.steps[picker].cardId, name: s.steps[picker].name }}
          uses={uses(s.steps[picker].cardId)}
          printingChoice={section.printings?.[s.steps[picker].cardId] ?? null}
          stepCard={section.stepCards?.[String(picker)] ?? null}
          onChoosePrinting={(choice) => choosePrinting(s.steps[picker].cardId, choice)}
          onChooseStepCard={(card) => chooseStepCard(picker, card)}
        />
      )}
    </div>
  );
}
