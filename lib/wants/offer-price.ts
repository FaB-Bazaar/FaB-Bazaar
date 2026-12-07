/**
 * The price someone will pay for a card on a BUY list. Pure.
 *
 * Two ways to say it, chosen per card:
 *   - fixed:   a dollar amount
 *   - percent: a percent of TCG low (THE price — project rule), so the offer
 *              follows the market
 *
 * Stored as `wants_items.max_price` (fixed) or `wants_items.price_percent`
 * (percent), never both.
 */

export type WantOffer = { mode: 'fixed'; value: number } | { mode: 'percent'; value: number };

/** The percent of TCG low a percent offer starts at (owner call, 2026-12). */
export const DEFAULT_OFFER_PERCENT = 85;
export const defaultPercentOffer = (): WantOffer => ({ mode: 'percent', value: DEFAULT_OFFER_PERCENT });

const MAX_FIXED = 100_000; // dollars
const MAX_PERCENT = 500;

const toCents = (n: number) => Math.round(n * 100) / 100;

/** Today's dollar offer; null when there is none, or a percent offer has no TCG low to work from. */
export function computeOfferPrice(offer: WantOffer | null | undefined, tcgLow: number | null | undefined): number | null {
  if (!offer) return null;
  if (offer.mode === 'fixed') return toCents(offer.value);
  if (!tcgLow || tcgLow <= 0) return null;
  return toCents((tcgLow * offer.value) / 100);
}

/** Validate what a request sent. `null` clears the offer. */
export function normalizeOffer(
  input: unknown
): { ok: true; offer: WantOffer | null } | { ok: false; error: string } {
  if (input === null) return { ok: true, offer: null };
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'An offer is a fixed amount or a percent of TCG Low' };
  }
  const { mode, value: raw } = input as { mode?: unknown; value?: unknown };
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, error: 'The offer needs a number' };
  }

  if (mode === 'fixed') {
    if (value <= 0 || value > MAX_FIXED) return { ok: false, error: 'A fixed offer must be more than $0' };
    return { ok: true, offer: { mode: 'fixed', value: toCents(value) } };
  }
  if (mode === 'percent') {
    if (value <= 0 || value > MAX_PERCENT) {
      return { ok: false, error: `A percent offer must be between 1% and ${MAX_PERCENT}% of TCG Low` };
    }
    return { ok: true, offer: { mode: 'percent', value: toCents(value) } };
  }
  return { ok: false, error: 'An offer is a fixed amount or a percent of TCG Low' };
}

/** What a visitor reads on the card; null when no offer is set. */
export function describeOffer(offer: WantOffer | null | undefined, tcgLow: number | null | undefined): string | null {
  if (!offer) return null;
  const price = computeOfferPrice(offer, tcgLow);
  if (offer.mode === 'fixed') return `Paying $${price!.toFixed(2)}`;
  const percent = `${offer.value}% of TCG Low`;
  return price === null ? `Paying ${percent}` : `Paying $${price.toFixed(2)} (${percent})`;
}

/** The stored columns for an offer (or for none). */
export function offerToColumns(offer: WantOffer | null): { maxPrice: number | null; pricePercent: number | null } {
  if (!offer) return { maxPrice: null, pricePercent: null };
  return offer.mode === 'fixed'
    ? { maxPrice: offer.value, pricePercent: null }
    : { maxPrice: null, pricePercent: offer.value };
}

/** The offer held in the stored columns; a percent wins if both were ever set. */
export function offerFromColumns(row: { maxPrice?: number | null; pricePercent?: number | null }): WantOffer | null {
  if (row.pricePercent != null) return { mode: 'percent', value: row.pricePercent };
  if (row.maxPrice != null) return { mode: 'fixed', value: row.maxPrice };
  return null;
}
