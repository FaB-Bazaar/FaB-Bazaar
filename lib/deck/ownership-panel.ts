// View model for the "Do I own this?" side panel on Decks to Beat: one deck
// compared with the signed-in user's collection (deckService
// getInventoryComparison, matchBy 'card' — any printing of a card counts),
// split into the copies still needed and the cards already covered.
//
// Each card links to its printing page on the card's CHEAPEST printing, and the
// gap is priced at that printing (the cheapest way to fill it), falling back to
// the printing the deck lists. Prices are tcg_low only. A card with no tcg_low
// shows no cost and is left out of the cost to finish (counted in `unpriced`),
// so the total always equals the sum of the rows on screen.

import type { InventoryComparisonDTO } from '@/lib/services/contracts/IDeckService'

export interface OwnershipNeedRow {
  key: string
  name: string
  /** 0 = no pitch */
  pitch: number
  needed: number
  owned: number
  /** copies still to get */
  short: number
  /** short × tcg_low of the cheapest printing, null when the card has no tcg_low */
  cost: number | null
  /** printing page to open: the cheapest printing, else the one the deck lists */
  linkPrintingId: string
  /** card image for the hover preview */
  imageUrl: string | null
}

export interface OwnershipHaveRow {
  key: string
  name: string
  pitch: number
  needed: number
  owned: number
  linkPrintingId: string
  imageUrl: string | null
}

export interface OwnershipPanelModel {
  need: OwnershipNeedRow[]
  have: OwnershipHaveRow[]
  /** counts are copies, not distinct cards */
  totals: { needed: number; owned: number; short: number; percent: number; cost: number }
  /** rows in `need` with no tcg_low */
  unpriced: number
}

const cents = (n: number) => Math.round(n * 100) / 100
const byPitchThenName = (a: { pitch: number; name: string }, b: { pitch: number; name: string }) =>
  a.pitch - b.pitch || a.name.localeCompare(b.name)

export function buildOwnershipPanel(comparison: InventoryComparisonDTO): OwnershipPanelModel {
  const needRow = (
    r: {
      printingId: string; cardUniqueId?: string; cardName: string; pitch?: number; needed: number
      tcgLow?: number; cheapestPrintingId?: string; cheapestTcgLow?: number; imageUrl?: string
    },
    owned: number,
    short: number,
  ): OwnershipNeedRow => {
    const price = typeof r.cheapestTcgLow === 'number' ? r.cheapestTcgLow : r.tcgLow
    return {
    key: r.cardUniqueId ?? r.printingId,
    name: r.cardName,
    pitch: r.pitch ?? 0,
    needed: r.needed,
    owned,
    short,
    cost: typeof price === 'number' ? cents(short * price) : null,
    linkPrintingId: r.cheapestPrintingId ?? r.printingId,
    imageUrl: r.imageUrl ?? null,
    }
  }

  const need = [
    ...comparison.missing.map(r => needRow(r, 0, r.needed)),
    ...comparison.partial.map(r => needRow(r, r.owned, r.shortage)),
  ].sort(byPitchThenName)

  const have = comparison.owned
    .map(r => ({
      key: r.cardUniqueId ?? r.printingId, name: r.cardName, pitch: r.pitch ?? 0, needed: r.needed, owned: r.owned,
      linkPrintingId: r.cheapestPrintingId ?? r.printingId, imageUrl: r.imageUrl ?? null,
    }))
    .sort(byPitchThenName)

  const { totalNeeded, totalOwned, totalMissing, completionPercentage } = comparison.summary
  return {
    need,
    have,
    totals: {
      needed: totalNeeded,
      owned: totalOwned,
      short: totalMissing,
      percent: completionPercentage,
      cost: cents(need.reduce((sum, r) => sum + (r.cost ?? 0), 0)),
    },
    unpriced: need.filter(r => r.cost === null).length,
  }
}
