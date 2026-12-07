// components/wants/OfferControl.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { computeOfferPrice, describeOffer, normalizeOffer, type WantOffer } from "@/lib/wants/offer-price";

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
  const [mode, setMode] = useState<WantOffer["mode"]>("fixed");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start from the saved offer each time the editor opens.
  useEffect(() => {
    if (!open) return;
    setMode(offer?.mode ?? "fixed");
    setValue(offer ? String(offer.value) : "");
    setError(null);
  }, [open]);

  const text = describeOffer(offer, tcgLow);
  const draft = normalizeOffer({ mode, value });
  const preview = draft.ok && draft.offer?.mode === "percent" ? computeOfferPrice(draft.offer, tcgLow) : null;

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
          <RadioGroup
            value={mode}
            onValueChange={(next) => {
              setMode(next as WantOffer["mode"]);
              setValue("");
              setError(null);
            }}
            aria-label="How to set the price"
            className="space-y-1"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="fixed" id="offer-mode-fixed" aria-label="Fixed price" />
              <Label htmlFor="offer-mode-fixed" className="text-base font-normal cursor-pointer">
                Fixed price
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="percent" id="offer-mode-percent" aria-label="% of TCG Low" />
              <Label htmlFor="offer-mode-percent" className="text-base font-normal cursor-pointer">
                % of TCG Low
              </Label>
            </div>
          </RadioGroup>

          <div className="flex items-center gap-2">
            {mode === "fixed" && <span className="text-base">$</span>}
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step={mode === "fixed" ? "0.01" : "1"}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              aria-label={mode === "fixed" ? "Price in dollars" : "Percent of TCG Low"}
              className="text-base"
              autoFocus
            />
            {mode === "percent" && <span className="text-base">%</span>}
          </div>

          {mode === "percent" && (
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {preview !== null
                ? `$${preview.toFixed(2)} today. It follows TCG Low.`
                : tcgLow
                  ? "It follows TCG Low."
                  : "This card has no TCG Low yet; the dollar amount shows once it does."}
            </p>
          )}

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
