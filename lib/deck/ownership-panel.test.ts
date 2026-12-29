import { describe, it, expect } from 'vitest'
import type { InventoryComparisonDTO } from '@/lib/services/contracts/IDeckService'
import { buildOwnershipPanel } from './ownership-panel'

// The "Do I own this?" side panel on Decks to Beat: one deck compared with the
// signed-in user's collection, split into what they still need and what they have.
const row = (cardName: string, pitch: number | undefined, needed: number, extra: Record<string, unknown> = {}) => ({
  printingId: `${cardName}-${pitch ?? 0}`,
  cardName,
  pitch,
  needed,
  ...extra,
})

const comparison = (over: Partial<InventoryComparisonDTO>): InventoryComparisonDTO => ({
  owned: [],
  missing: [],
  partial: [],
  summary: { totalNeeded: 0, totalOwned: 0, totalMissing: 0, completionPercentage: 100, estimatedMissingValue: 0 },
  ...over,
} as InventoryComparisonDTO)

describe('buildOwnershipPanel', () => {
  it('lists a card the user has none of as needed in full, priced at tcg_low per copy', () => {
    const panel = buildOwnershipPanel(comparison({
      missing: [row('Command and Conquer', 1, 3, { tcgLow: 46.99, tcgMarket: 50.19 })] as any,
    }))
    expect(panel.need).toEqual([
      { key: 'Command and Conquer-1', name: 'Command and Conquer', pitch: 1, needed: 3, owned: 0, short: 3, cost: 140.97, linkPrintingId: 'Command and Conquer-1', imageUrl: null },
    ])
  })

  it('lists a card the user has some of with how many are still short', () => {
    const panel = buildOwnershipPanel(comparison({
      partial: [row('Sink Below', 1, 3, { owned: 1, shortage: 2, tcgLow: 0.88 })] as any,
    }))
    expect(panel.need).toEqual([
      { key: 'Sink Below-1', name: 'Sink Below', pitch: 1, needed: 3, owned: 1, short: 2, cost: 1.76, linkPrintingId: 'Sink Below-1', imageUrl: null },
    ])
  })

  it('lists fully owned cards under have, never under need', () => {
    const panel = buildOwnershipPanel(comparison({
      owned: [row('Pummel', 1, 3, { owned: 3 })] as any,
    }))
    expect(panel.need).toEqual([])
    expect(panel.have).toEqual([{ key: 'Pummel-1', name: 'Pummel', pitch: 1, needed: 3, owned: 3, linkPrintingId: 'Pummel-1', imageUrl: null }])
  })

  it('leaves the cost out when the card has no tcg_low — never the market price', () => {
    const panel = buildOwnershipPanel(comparison({
      missing: [row('Mystery Promo', undefined, 1, { tcgMarket: 300 })] as any,
    }))
    expect(panel.need[0].cost).toBeNull()
  })

  it('sorts each list by pitch (none, red, yellow, blue), then by name', () => {
    const panel = buildOwnershipPanel(comparison({
      missing: [row('Zipper Hit', 3, 3), row('Crankshaft', 1, 3), row('Fyendal\'s Spring Tunic', undefined, 1)] as any,
      partial: [row('Big Bertha', 3, 3, { owned: 1, shortage: 2 }), row('Aether Sink', 2, 1, { owned: 0, shortage: 1 })] as any,
    }))
    expect(panel.need.map(r => r.name)).toEqual(["Fyendal's Spring Tunic", 'Crankshaft', 'Aether Sink', 'Big Bertha', 'Zipper Hit'])
  })

  // Each card links to its printing page, on the cheapest printing, and the
  // cost shown is that printing's price — the cheapest way to fill the gap.
  it('links a card to its cheapest printing and prices the gap at it', () => {
    const panel = buildOwnershipPanel(comparison({
      missing: [row('Command and Conquer', 1, 3, { tcgLow: 46.99, cheapestPrintingId: 'cheap-cnc', cheapestTcgLow: 40, imageUrl: 'https://img/cnc' })] as any,
      owned: [row('Pummel', 1, 3, { owned: 3, cheapestPrintingId: 'cheap-pummel', imageUrl: 'https://img/pummel' })] as any,
    }))
    expect(panel.need[0]).toMatchObject({ linkPrintingId: 'cheap-cnc', cost: 120, imageUrl: 'https://img/cnc' })
    expect(panel.have[0]).toMatchObject({ linkPrintingId: 'cheap-pummel', imageUrl: 'https://img/pummel' })
  })

  it('falls back to the printing the deck lists when the card has no cheapest printing', () => {
    const panel = buildOwnershipPanel(comparison({
      missing: [row('Mystery Promo', undefined, 1, { tcgLow: 5 })] as any,
    }))
    expect(panel.need[0]).toMatchObject({ linkPrintingId: 'Mystery Promo-0', cost: 5 })
    expect(panel.need[0].imageUrl).toBeNull()
  })

  it('totals copies, not card names', () => {
    const panel = buildOwnershipPanel(comparison({
      owned: [row('Pummel', 1, 3, { owned: 3 })] as any,
      partial: [row('Sink Below', 1, 3, { owned: 1, shortage: 2, tcgLow: 1 })] as any,
      missing: [row('Command and Conquer', 1, 3, { tcgLow: 10 })] as any,
      summary: { totalNeeded: 9, totalOwned: 4, totalMissing: 5, completionPercentage: 44, estimatedMissingValue: 32 },
    }))
    expect(panel.totals).toEqual({ needed: 9, owned: 4, short: 5, percent: 44, cost: 32 })
  })

  it('reports the cost to finish from the priced rows only, so it matches what is listed', () => {
    const panel = buildOwnershipPanel(comparison({
      missing: [row('Priced', 1, 2, { tcgLow: 5 }), row('Unpriced', 1, 1, { tcgMarket: 99 })] as any,
      summary: { totalNeeded: 3, totalOwned: 0, totalMissing: 3, completionPercentage: 0, estimatedMissingValue: 109 },
    }))
    expect(panel.totals.cost).toBe(10)
    expect(panel.unpriced).toBe(1)
  })
})
