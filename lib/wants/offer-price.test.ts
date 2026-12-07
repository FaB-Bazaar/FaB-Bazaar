/**
 * Unit tests: the price someone will pay for a card on a BUY list — a fixed
 * amount, or a percent of TCG low that follows the market.
 */
import { describe, it, expect } from 'vitest';
import { computeOfferPrice, normalizeOffer, describeOffer, DEFAULT_OFFER_PERCENT, defaultPercentOffer } from './offer-price';

describe('computeOfferPrice', () => {
  it('is the fixed amount, whatever the market price', () => {
    expect(computeOfferPrice({ mode: 'fixed', value: 12.5 }, 40)).toBe(12.5);
    expect(computeOfferPrice({ mode: 'fixed', value: 12.5 }, null)).toBe(12.5);
  });

  it('is that percent of TCG low, rounded to the cent', () => {
    expect(computeOfferPrice({ mode: 'percent', value: 80 }, 10)).toBe(8);
    expect(computeOfferPrice({ mode: 'percent', value: 85 }, 3.33)).toBe(2.83);
    expect(computeOfferPrice({ mode: 'percent', value: 110 }, 20)).toBe(22);
  });

  it('has no price for a percent offer when the card has no TCG low', () => {
    expect(computeOfferPrice({ mode: 'percent', value: 80 }, null)).toBeNull();
    expect(computeOfferPrice({ mode: 'percent', value: 80 }, undefined)).toBeNull();
    expect(computeOfferPrice({ mode: 'percent', value: 80 }, 0)).toBeNull();
  });

  it('has no price when no offer is set', () => {
    expect(computeOfferPrice(null, 10)).toBeNull();
    expect(computeOfferPrice(undefined, 10)).toBeNull();
  });
});

describe('normalizeOffer (what a request may send)', () => {
  it('accepts a fixed amount and rounds it to the cent', () => {
    expect(normalizeOffer({ mode: 'fixed', value: 12.345 })).toEqual({ ok: true, offer: { mode: 'fixed', value: 12.35 } });
    expect(normalizeOffer({ mode: 'fixed', value: '7' })).toEqual({ ok: true, offer: { mode: 'fixed', value: 7 } });
  });

  it('accepts a percent of TCG low', () => {
    expect(normalizeOffer({ mode: 'percent', value: 80 })).toEqual({ ok: true, offer: { mode: 'percent', value: 80 } });
  });

  it('clears the offer on null', () => {
    expect(normalizeOffer(null)).toEqual({ ok: true, offer: null });
  });

  it('refuses amounts and percents that make no sense', () => {
    expect(normalizeOffer({ mode: 'fixed', value: -1 }).ok).toBe(false);
    expect(normalizeOffer({ mode: 'fixed', value: 0 }).ok).toBe(false);
    expect(normalizeOffer({ mode: 'fixed', value: 1_000_000 }).ok).toBe(false);
    expect(normalizeOffer({ mode: 'percent', value: 0 }).ok).toBe(false);
    expect(normalizeOffer({ mode: 'percent', value: 501 }).ok).toBe(false);
    expect(normalizeOffer({ mode: 'fixed', value: 'abc' }).ok).toBe(false);
    expect(normalizeOffer({ mode: 'weird', value: 5 }).ok).toBe(false);
    expect(normalizeOffer('12').ok).toBe(false);
  });
});

describe('the default percent offer', () => {
  it('is 85% of TCG low', () => {
    expect(DEFAULT_OFFER_PERCENT).toBe(85);
    expect(defaultPercentOffer()).toEqual({ mode: 'percent', value: 85 });
  });
});

describe('describeOffer (what a visitor reads)', () => {
  it('shows a fixed offer as dollars', () => {
    expect(describeOffer({ mode: 'fixed', value: 12.5 }, 40)).toBe('Paying $12.50');
  });

  it('shows a percent offer as today\'s dollars and the percent', () => {
    expect(describeOffer({ mode: 'percent', value: 80 }, 10)).toBe('Paying $8.00 (80% of TCG Low)');
  });

  it('shows only the percent when the card has no TCG low yet', () => {
    expect(describeOffer({ mode: 'percent', value: 80 }, null)).toBe('Paying 80% of TCG Low');
  });

  it('says nothing when no offer is set', () => {
    expect(describeOffer(null, 10)).toBeNull();
  });
});
