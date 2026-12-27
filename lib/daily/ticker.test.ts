// The /daily ticker: last night's 24-hour moves, biggest first.

import { describe, it, expect } from 'vitest'
import { tickerMovers } from './ticker'

type Row = { printingId: string; pctChange: number | null }
const row = (printingId: string, pctChange: number | null): Row => ({ printingId, pctChange })

function market(over: Partial<Record<'gainers' | 'decliners' | 'breakouts' | 'steadyRisers', Row[]>> = {}) {
  return { gainers: [], decliners: [], breakouts: [], steadyRisers: [], ...over }
}

describe('tickerMovers', () => {
  it('mixes gainers and decliners, biggest move first', () => {
    const items = tickerMovers(
      market({
        gainers: [row('g1', 150), row('g2', 12)],
        decliners: [row('d1', -70), row('d2', -13)],
      }),
    )
    expect(items.map((m) => m.printingId)).toEqual(['g1', 'd1', 'd2', 'g2'])
  })

  it('leaves out the 30-day signals', () => {
    const items = tickerMovers(
      market({ gainers: [row('g1', 20)], breakouts: [row('b1', 50)], steadyRisers: [row('s1', 30)] }),
    )
    expect(items.map((m) => m.printingId)).toEqual(['g1'])
  })

  it('skips a mover with no percent change', () => {
    const items = tickerMovers(market({ gainers: [row('g1', null), row('g2', 15)] }))
    expect(items.map((m) => m.printingId)).toEqual(['g2'])
  })

  it('is empty when there is no market data', () => {
    expect(tickerMovers(null)).toEqual([])
  })
})
