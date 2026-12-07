// components/wants/OfferControl.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { computeOfferPrice, DEFAULT_OFFER_PERCENT, describeOffer, normalizeOffer, type WantOffer } from "@/lib/wants/offer-price";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400";

/** What a buy-list card's owner will pay, as visitors read it. Nothing when no offer is set. */
export function OfferLine({ offer, tcgLow }: { offer?: WantOffer | null; tcgLow?: number | null }) {
  const text = describeOffer(offer, tcgLow);
  if (!text) return null;
  return (
    <div data-testid="wants-offer" className="text-sm font-semibold text-gray-900 dark:text-gray-100">
      {text}
    </div>
  );
}

/** A price being typed: `none` only where no price is a choice (adding a card). */
export interface OfferDraft {
  mode: WantOffer["mode"] | "none";
  value: string;
}

/** The draft a price starts from when adding a card: 85% of TCG Low. */
export const defaultOfferDraft = (): OfferDraft => ({ mode: "percent", value: String(DEFAULT_OFFER_PERCENT) });

/** The offer a draft stands for: null for "no price", an error message when the number makes no sense. */
export function offerFromDraft(draft: OfferDraft): { ok: true; offer: WantOffer | null } | { ok: false; error: string } {
  if (draft.mode === "none") return { ok: true, offer: null };
  return normalizeOffer({ mode: draft.mode, value: draft.value });
}

interface OfferFieldsProps {
  /** Keeps ids unique when two editors are on screen. */
  idPrefix: string;
  draft: OfferDraft;
  onChange: (draft: OfferDraft) => void;
  tcgLow?: number | null;
  /** Offer "No price" as a third choice. */
  allowNone?: boolean;
  autoFocus?: boolean;
}

/**
 * The price fields shared by the card's price editor and the add-card dialog:
 * fixed price or percent of TCG Low (which starts at 85%), and the number.
 */
export function OfferFields({ idPrefix, draft, onChange, tcgLow, allowNone = false, autoFocus = false }: OfferFieldsProps) {
  const parsed = offerFromDraft(draft);
  const preview = parsed.ok && parsed.offer?.mode === "percent" ? computeOfferPrice(parsed.offer, tcgLow) : null;

  const choices: Array<{ value: OfferDraft["mode"]; label: string }> = [
    { value: "percent", label: "% of TCG Low" },
    { value: "fixed", label: "Fixed price" },
    ...(allowNone ? [{ value: "none" as const, label: "No price" }] : []),
  ];

  return (
    <div className="space-y-3">
      <RadioGroup
        value={draft.mode}
        onValueChange={(next) =>
          onChange({
            mode: next as OfferDraft["mode"],
            // A percent starts at the default; a fixed price is typed fresh
            value: next === "percent" ? String(DEFAULT_OFFER_PERCENT) : "",
          })
        }
        aria-label="How to set the price"
        className="space-y-1"
      >
        {choices.map(({ value, label }) => (
          <div key={value} className="flex items-center gap-2">
            <RadioGroupItem value={value} id={`${idPrefix}-${value}`} aria-label={label} />
            <Label htmlFor={`${idPrefix}-${value}`} className="text-base font-normal cursor-pointer">
              {label}
            </Label>
          </div>
        ))}
      </RadioGroup>

      {draft.mode !== "none" && (
        <div className="flex items-center gap-2">
          {draft.mode === "fixed" && <span className="text-base">$</span>}
          <Input
            type="number"
            inputMode="decimal"
            min="0"
            step={draft.mode === "fixed" ? "0.01" : "1"}
            value={draft.value}
            onChange={(e) => onChange({ ...draft, value: e.target.value })}
            aria-label={draft.mode === "fixed" ? "Price in dollars" : "Percent of TCG Low"}
            className="text-base"
            autoFocus={autoFocus}
          />
          {draft.mode === "percent" && <span className="text-base">%</span>}
        </div>
      )}

      {draft.mode === "percent" && (
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {preview !== null
            ? `$${preview.toFixed(2)} today. It follows TCG Low.`
            : tcgLow
              ? "It follows TCG Low."
              : "This card has no TCG Low yet; the dollar amount shows once it does."}
        </p>
      )}
    </div>
  );
}

interface OfferControlProps {
  cardName: string;
  offer?: WantOffer | null;
  tcgLow?: number | null;
  /** Resolve with an error message to keep the editor open, or null on success. */
  onChange: (offer: WantOffer | null) => Promise<string | null>;
}

/**
 * The owner's control for a buy-list card's price: shows the current offer
 * (or "Set price") and opens a small editor — a fixed amount, or a percent of
 * TCG Low that follows the market.
 */
export function OfferControl({ cardName, offer, tcgLow, onChange }: OfferControlProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<WantOffer["mode"]>("percent");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start from the saved offer each time the editor opens.
  useEffect(() => {
    if (!open) return;
    // No price yet: start from the default, 85% of TCG Low
    setMode(offer?.mode ?? "percent");
    setValue(offer ? String(offer.value) : String(DEFAULT_OFFER_PERCENT));
    setError(null);
  }, [open]);

  const text = describeOffer(offer, tcgLow);
  const draft = normalizeOffer({ mode, value });

  const apply = async (next: WantOffer | null) => {
    if (busy) return;
    setBusy(true);
    const failure = await onChange(next);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setOpen(false);
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draft.ok) {
      setError(draft.error);
      return;
    }
    void apply(draft.offer);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={text ? "wants-offer" : "wants-offer-set"}
          aria-label={text ? undefined : `Set the price you will pay for ${cardName}`}
          onClick={(e) => e.stopPropagation()}
          className={`w-full rounded px-2 py-1 text-left text-sm ${FOCUS} ${
            text
              ? "font-semibold text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700"
              : "text-gray-700 dark:text-gray-300 border border-dashed border-gray-400 dark:border-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
          }`}
        >
          {text ?? "Set price"}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72" onClick={(e) => e.stopPropagation()}>
        <form onSubmit={save} className="space-y-3">
          <p className="text-base font-medium">What you will pay</p>
          <OfferFields
            idPrefix="offer-edit"
            draft={{ mode, value }}
            onChange={(next) => {
              setMode(next.mode as WantOffer["mode"]);
              setValue(next.value);
              setError(null);
            }}
            tcgLow={tcgLow}
            autoFocus
          />

          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            {offer ? (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void apply(null)}>
                Remove price
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" size="sm" disabled={busy || !value.trim()}>
              Save price
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
