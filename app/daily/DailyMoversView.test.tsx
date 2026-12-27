// app/daily/DailyMoversView.test.tsx
//
// Buy links on /daily. The "Your movers" full tiles always had one; the market
// tier (all an anonymous visitor sees) and the sparse-day compact rows had
// none, so most /daily traffic landed on a page with zero affiliate links.

import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import type { DailyMoverDTO, MarketMoverDTO, MarketMoversDTO, MoversInCollectionDTO } from '@/lib/services/contracts/IDailyMoversService'

const routerPush = vi.fn()
vi.mock('next/navigation', () => ({ usePathname: () => '/daily', useRouter: () => ({ push: routerPush }) }))
vi.mock('next/image', () => ({
  default: (props: { src: string; alt: string }) => <img src={props.src} alt={props.alt} />,
}))
// Advertising consent withheld → the buy link's href is the plain product URL,
// which keeps the assertions readable.
vi.mock('@/contexts/CookieConsentContext', () => ({
  useCookieConsent: () => ({ consentOptions: { necessary: true, functional: false, analytics: true, advertising: false } }),
}))

import { DailyMoversView } from './DailyMoversView'

const PRODUCT = 'https://www.tcgplayer.com/product/198609?Language=English'

function marketMover(over: Partial<MarketMoverDTO> = {}): MarketMoverDTO {
  return {
    printingId: 'p1',
    signalType: 'top_gainer',
    rankInSignal: 1,
    displayName: 'Enlightened Strike',
    set: 'wtr',
    edition: 'A',
    foiling: 'S',
    rarity: 'M',
    imageUrl: null,
    tcgplayerUrl: PRODUCT,
    pAtSignal: 12.5,
    refPrice: 10,
    dollarChange: 2.5,
    pctChange: 25,
    ...over,
  }
}

function marketDto(gainers: MarketMoverDTO[]): MarketMoversDTO {
  return { asOfDate: '2026-09-18', totalCount: gainers.length, gainers, decliners: [], breakouts: [], steadyRisers: [] }
}

function userMover(over: Partial<DailyMoverDTO> = {}): DailyMoverDTO {
  return { ...marketMover(), quantity: 2, binderId: 'b1', binderName: 'Main', dollarImpact: 5, decks: [], ...over }
}

// The ticker repeats names and prices, so market-list assertions look inside the list.
const marketList = () => within(screen.getByTestId('market-movers'))
const buyLinks = () => screen.queryAllByRole('link', { name: /buy/i })
const affiliateFeatures = () =>
  (window.gtag as ReturnType<typeof vi.fn>).mock.calls
    .filter((c) => c[0] === 'event' && c[1] === 'affiliate_click')
    .map((c) => (c[2] as { feature: string }).feature)

beforeEach(() => {
  window.gtag = vi.fn()
  routerPush.mockReset()
})

describe('/daily market tier', () => {
  it('renders a buy link on a market tile for an anonymous visitor', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={marketDto([marketMover()])} error={null} />)
    const links = buyLinks()
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', PRODUCT)
  })

  it('reports the click as market_<signal>', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={marketDto([marketMover()])} error={null} />)
    fireEvent.click(buyLinks()[0])
    expect(affiliateFeatures()).toEqual(['market_top_gainer'])
  })

  it('renders no buy link when the printing has no TCGplayer product', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={marketDto([marketMover({ tcgplayerUrl: null })])} error={null} />)
    expect(buyLinks()).toHaveLength(0)
  })

  it('never nests the buy link inside the card link (invalid HTML)', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={marketDto([marketMover()])} error={null} />)
    const link = buyLinks()[0]
    expect(link.parentElement?.closest('a')).toBeNull()
    // the card itself is still reachable
    expect(screen.getAllByRole('link', { name: /Enlightened Strike/ }).length).toBeGreaterThan(0)
  })
})

describe('/daily sparse-day compact rows', () => {
  const sparse: MoversInCollectionDTO = {
    asOfDate: '2026-09-18',
    totalCount: 1,
    totalImpact: 5,
    dayImpact: 5,
    dayCount: 1,
    gainers: [userMover()],
    decliners: [],
    breakouts: [],
    steadyRisers: [],
  }

  it('renders a buy link on the compact row and reports it as mover_compact_<signal>', () => {
    render(<DailyMoversView signedIn={true} userMovers={sparse} market={marketDto([])} error={null} />)
    const links = buyLinks()
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', PRODUCT)
    fireEvent.click(links[0])
    expect(affiliateFeatures()).toEqual(['mover_compact_top_gainer'])
  })
})

describe('/daily your movers — one row per card', () => {
  // 6+ movers used to switch to per-signal sections, repeating a card under
  // every signal it hit (and once per binder that holds it).
  const busy = (over: Partial<MoversInCollectionDTO> = {}): MoversInCollectionDTO => ({
    asOfDate: '2026-09-18',
    totalCount: 7,
    totalImpact: 20,
    dayImpact: -30,
    dayCount: 5,
    gainers: [
      userMover({ printingId: 'call', displayName: 'Call to the Grave', binderId: 'b1', binderName: 'Pirate' }),
      ...['a', 'b', 'c'].map((id) => userMover({ printingId: id, displayName: `Card ${id}`, binderId: 'b1' })),
    ],
    breakouts: [
      userMover({ printingId: 'call', displayName: 'Call to the Grave', signalType: 'breakout', binderId: 'b1', binderName: 'Pirate' }),
    ],
    steadyRisers: [],
    decliners: [
      userMover({ printingId: 'levia', displayName: 'Levia, Redeemed', signalType: 'top_decliner', quantity: 1, dollarImpact: -25, binderId: 'b2', binderName: 'Trade' }),
      userMover({ printingId: 'levia', displayName: 'Levia, Redeemed', signalType: 'top_decliner', quantity: 1, dollarImpact: -25, binderId: 'b3', binderName: 'Brute' }),
    ],
    ...over,
  })

  it('shows a card that hit two signals once, tagged with both in plain words', () => {
    render(<DailyMoversView signedIn={true} userMovers={busy()} market={marketDto([])} error={null} />)
    expect(screen.getAllByRole('link', { name: 'Call to the Grave' })).toHaveLength(1)
    const row = screen.getByRole('link', { name: 'Call to the Grave' }).closest('[data-testid="mover-row"]') as HTMLElement
    expect(row.textContent).toContain('Up 24h')
    expect(row.textContent).toContain('New 30-day high')
  })

  it('shows a card held in two binders once, with the combined count and both binders', () => {
    render(<DailyMoversView signedIn={true} userMovers={busy()} market={marketDto([])} error={null} />)
    expect(screen.getAllByRole('link', { name: 'Levia, Redeemed' })).toHaveLength(1)
    const row = screen.getByRole('link', { name: 'Levia, Redeemed' }).closest('[data-testid="mover-row"]') as HTMLElement
    expect(row.textContent).toContain('2 copies')
    expect(row.querySelector('a[href="/binder/b2"]')).not.toBeNull()
    expect(row.querySelector('a[href="/binder/b3"]')).not.toBeNull()
  })

  it('has no per-signal section headings for your cards, and no heading icons anywhere', () => {
    const { container } = render(
      <DailyMoversView signedIn={true} userMovers={busy()} market={marketDto([marketMover({ printingId: 'm1' })])} error={null} />,
    )
    expect(screen.queryByRole('heading', { level: 2, name: 'Top Gainers' })).toBeNull()
    for (const h of container.querySelectorAll('h1, h2, h3')) {
      expect(h.parentElement?.querySelector(':scope > svg')).toBeNull()
    }
  })

  it('summarises in one line under the title, counting cards rather than signals', () => {
    render(<DailyMoversView signedIn={true} userMovers={busy()} market={marketDto([])} error={null} />)
    const summary = screen.getByTestId('movers-summary')
    // 7 signal rows, but only 5 distinct cards (call ×2 signals, levia ×2 binders)
    expect(summary.textContent).toMatch(/across 5 cards in your collection/)
    expect(summary.tagName).toBe('P')
  })

  it('marks set, foiling and rarity with the set logo, NF/RF/CF chip and rarity icon — not text pills', () => {
    render(<DailyMoversView signedIn={true} userMovers={busy()} market={marketDto([])} error={null} />)
    const row = screen.getByRole('link', { name: 'Card a' }).closest('[data-testid="mover-row"]') as HTMLElement
    expect(row.querySelector('img[alt="WTR"]')).not.toBeNull()
    expect(row.querySelector('[aria-label="Non-foil"]')?.textContent).toBe('NF')
    expect(row.querySelector('[title="Majestic"]')).not.toBeNull()
    expect(row.textContent).not.toContain('Welcome to Rathe')
  })
})

const marketRows = () => screen.queryAllByTestId('market-row')
const marketNames = () =>
  marketRows().map((r) => r.querySelector('a[href^="/printing/"]:not([aria-label])')?.textContent)
const marketRow = (name: string) => marketRows().find((r) => r.textContent?.includes(name)) as HTMLElement

describe('/daily around the market — tabs over one list', () => {
  const market: MarketMoversDTO = {
    asOfDate: '2026-09-18',
    totalCount: 3,
    gainers: [marketMover({ printingId: 'g1', displayName: 'Soul Shackle' })],
    breakouts: [marketMover({ printingId: 'b1', displayName: 'Vigor', signalType: 'breakout' })],
    steadyRisers: [],
    decliners: [marketMover({ printingId: 'd1', displayName: 'Aurora', signalType: 'top_decliner', pctChange: -16, dollarChange: -20 })],
  }

  it('shows one signal at a time, with a tab per non-empty signal', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual(['Top Gainers1', 'Breakouts1', 'Top Decliners1'])
    expect(screen.getByRole('tab', { name: /Top Gainers/ })).toHaveAttribute('aria-selected', 'true')
    expect(marketNames()).toEqual(['Soul Shackle'])
    expect(marketList().queryByText('Aurora')).toBeNull()
  })

  it('switches the list when another tab is picked', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    fireEvent.click(screen.getByRole('tab', { name: /Top Decliners/ }))
    expect(marketNames()).toEqual(['Aurora'])
    expect(marketList().queryByText('Soul Shackle')).toBeNull()
  })

  it('shows 12 rows, then the rest behind "Show N more"', () => {
    const many = { ...market, gainers: Array.from({ length: 15 }, (_, i) => marketMover({ printingId: `g${i}`, displayName: `Gainer ${i}` })) }
    render(<DailyMoversView signedIn={false} userMovers={null} market={many} error={null} />)
    expect(marketRows()).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: 'Show 3 more' }))
    expect(marketRows()).toHaveLength(15)
  })
})

describe('/daily your movers — a row reads as a sentence', () => {
  const one = (m: DailyMoverDTO): MoversInCollectionDTO => ({
    asOfDate: '2026-09-18', totalCount: 1, totalImpact: m.dollarImpact ?? 0,
    dayImpact: m.signalType === 'top_gainer' || m.signalType === 'top_decliner' ? m.dollarImpact ?? 0 : 0,
    dayCount: m.signalType === 'top_gainer' || m.signalType === 'top_decliner' ? 1 : 0,
    gainers: m.signalType === 'top_gainer' ? [m] : [], breakouts: m.signalType === 'breakout' ? [m] : [],
    steadyRisers: [], decliners: m.signalType === 'top_decliner' ? [m] : [],
  })
  const rowFor = (name: string) =>
    screen.getByRole('link', { name }).closest('[data-testid="mover-row"]') as HTMLElement

  it('states the price move with its timeframe, in cents', () => {
    render(<DailyMoversView signedIn={true} userMovers={one(userMover())} market={marketDto([])} error={null} />)
    expect(rowFor('Enlightened Strike').textContent).toContain('$10.00 → $12.50 since yesterday (+25%)')
  })

  it('names the 30-day window for a breakout', () => {
    render(<DailyMoversView signedIn={true} userMovers={one(userMover({ signalType: 'breakout' }))} market={marketDto([])} error={null} />)
    expect(rowFor('Enlightened Strike').textContent).toContain('vs 30-day high')
  })

  it('shows your gain once, labelled with the copies it covers', () => {
    render(<DailyMoversView signedIn={true} userMovers={one(userMover())} market={marketDto([])} error={null} />)
    const text = rowFor('Enlightened Strike').textContent ?? ''
    expect(text.split('+$5.00').length - 1).toBe(1)
    expect(text).toContain('your 2 copies')
  })

  it('collapses several decks to a count, but links a single deck', () => {
    const deck = (n: number) => ({ deckId: `d${n}`, publicId: `p${n}`, deckName: `Deck ${n}` })
    const { unmount } = render(
      <DailyMoversView signedIn={true} userMovers={one(userMover({ decks: [deck(1), deck(2), deck(3)] }))} market={marketDto([])} error={null} />,
    )
    expect(rowFor('Enlightened Strike').textContent).toContain('in 3 decks')
    expect(screen.queryByRole('link', { name: 'Deck 1' })).toBeNull()
    unmount()
    render(<DailyMoversView signedIn={true} userMovers={one(userMover({ decks: [deck(1)] }))} market={marketDto([])} error={null} />)
    expect(screen.getByRole('link', { name: 'Deck 1' })).toHaveAttribute('href', '/decks/p1')
  })

  it('puts a large set logo in the gap before the gain column (small one stays inline on phones)', () => {
    render(<DailyMoversView signedIn={true} userMovers={one(userMover())} market={marketDto([])} error={null} />)
    const logos = [...rowFor('Enlightened Strike').querySelectorAll('img[alt="WTR"]')]
    expect(logos[0].className).toMatch(/sm:hidden/)
    // Fills whatever width the row has left, rather than a fixed box in an empty gap.
    expect(logos[1].className).toMatch(/\bw-full\b/)
    const slot = logos[1].parentElement as HTMLElement
    expect(slot.className).toMatch(/\bflex-1\b/)
    expect(slot.className).toMatch(/hidden sm:flex/)
  })

  it('uses a larger card image', () => {
    render(<DailyMoversView signedIn={true} userMovers={one(userMover())} market={marketDto([])} error={null} />)
    const thumb = screen.getByRole('link', { name: 'View Enlightened Strike' })
    expect(thumb.className).toMatch(/\bw-20\b/)
  })

  // A tall logo used to set the row height; the card image then stretched to
  // it and cropped its sides. The logo must only fill space the row already has.
  it('keeps the card image at card proportions and takes the logo out of the row height', () => {
    render(<DailyMoversView signedIn={true} userMovers={one(userMover())} market={marketDto([])} error={null} />)
    const thumb = screen.getByRole('link', { name: 'View Enlightened Strike' })
    expect(thumb.className).toMatch(/\bself-start\b/)
    const logo = [...rowFor('Enlightened Strike').querySelectorAll('img[alt="WTR"]')][1]
    expect(logo.className).toMatch(/\babsolute\b/)
    expect(logo.className).toMatch(/\binset-0\b/)
    expect((logo.parentElement as HTMLElement).className).toMatch(/\brelative\b/)
  })
})

describe('/daily market list — a row spells the move out', () => {
  const market = marketDto([
    marketMover({ printingId: 'big', displayName: 'Big Mover', refPrice: 10, pAtSignal: 26, dollarChange: 16, pctChange: 160 }),
  ])

  it('is not a table, and has no bar to decode', () => {
    const { container } = render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    expect(container.querySelector('table')).toBeNull()
    expect(container.querySelector('[data-testid="change-bar"]')).toBeNull()
  })

  it('lays the rows out in columns on wide screens, one column on phones', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    const grid = marketRow('Big Mover').parentElement as HTMLElement
    expect(grid.className).toMatch(/\bgrid-cols-1\b/)
    expect(grid.className).toMatch(/\blg:grid-cols-2\b/)
    expect(grid.className).toMatch(/\bxl:grid-cols-3\b/)
  })

  it('states the old price, the new price, and the change in percent and dollars', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    expect(marketRow('Big Mover').textContent).toContain('$10.00 → $26.00')
    expect(marketRow('Big Mover').textContent).toContain('+160% (+$16.00)')
  })

  it('shows a drop with a minus sign', () => {
    const drop = { ...marketDto([]), decliners: [marketMover({ displayName: 'Dropper', signalType: 'top_decliner', refPrice: 50, pAtSignal: 30, dollarChange: -20, pctChange: -40 })] }
    render(<DailyMoversView signedIn={false} userMovers={null} market={drop} error={null} />)
    expect(marketRow('Dropper').textContent).toContain('-40% (−$20.00)')
  })

  it('puts a large set logo between the prices and the buy button (next to the name on phones)', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    const row = marketRow('Big Mover')
    const slot = row.querySelector('[data-testid="market-set-logo"]') as HTMLElement
    expect(slot.querySelector('img[alt="WTR"]')).not.toBeNull()
    expect(slot.className).toMatch(/\bhidden\b/)
    expect(slot.className).toMatch(/\bsm:flex\b/)
    // Order in the row: prices, then the logo slot, then the buy link.
    const price = marketList().getByText('$26.00')
    const buy = buyLinks()[0]
    expect(price.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(slot.compareDocumentPosition(buy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const inline = [...row.querySelectorAll('img[alt="WTR"]')].find((i) => !slot.contains(i)) as HTMLElement
    expect(inline.className).toMatch(/\bsm:hidden\b/)
  })

  it('shows set, foiling and rarity on every row, at every width', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    const row = marketRow('Big Mover')
    expect(row.querySelector('img[alt="WTR"]')).not.toBeNull()
    expect(row.querySelector('[aria-label="Non-foil"]')).not.toBeNull()
    expect(row.querySelector('[title="Majestic"]')).not.toBeNull()
  })
})

describe('/daily market list — rows are interactive', () => {
  const market = marketDto([marketMover({ printingId: 'p9', displayName: 'Clicky', imageUrl: 'https://img.test/clicky.webp' })])

  it('opens the printing when the row is clicked anywhere', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    fireEvent.click(marketList().getByText('$12.50'))
    expect(routerPush).toHaveBeenCalledWith('/printing/p9')
  })

  it('leaves the buy link alone — it does not also open the printing', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    fireEvent.click(buyLinks()[0])
    expect(routerPush).not.toHaveBeenCalled()
  })

  it('shows a large card preview while the thumbnail is hovered', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    expect(screen.queryByTestId('card-preview')).toBeNull()
    const thumb = marketRow('Clicky').querySelector('a[aria-label="View Clicky"]') as HTMLElement
    fireEvent.mouseEnter(thumb)
    expect(screen.getByTestId('card-preview').querySelector('img')).toHaveAttribute('src', 'https://img.test/clicky.webp')
    fireEvent.mouseLeave(thumb)
    expect(screen.queryByTestId('card-preview')).toBeNull()
  })
})

describe('/daily market list — quick filters', () => {
  const market: MarketMoversDTO = {
    asOfDate: '2026-09-18', totalCount: 4,
    gainers: [
      marketMover({ printingId: 'a', displayName: 'Cheap Nonfoil', foiling: 'S', pAtSignal: 3 }),
      marketMover({ printingId: 'b', displayName: 'Mid Rainbow', foiling: 'R', pAtSignal: 30 }),
      marketMover({ printingId: 'c', displayName: 'Big Cold', foiling: 'C', pAtSignal: 300 }),
    ],
    breakouts: [marketMover({ printingId: 'x', displayName: 'Cheap Breakout', signalType: 'breakout', pAtSignal: 2 })],
    steadyRisers: [], decliners: [],
  }
  const chip = (name: string) => screen.getByRole('button', { name })

  it('hides cards under the chosen price floor', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    fireEvent.click(chip('$20+'))
    expect(marketNames()).toEqual(['Mid Rainbow', 'Big Cold'])
    expect(chip('$20+')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(chip('Any price'))
    expect(marketNames()).toHaveLength(3)
  })

  it('shows only foils, or only non-foils', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    fireEvent.click(chip('Foil'))
    expect(marketNames()).toEqual(['Mid Rainbow', 'Big Cold'])
    fireEvent.click(chip('Non-foil'))
    expect(marketNames()).toEqual(['Cheap Nonfoil'])
  })

  it('keeps the filter when switching tabs, and says so when nothing matches', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    fireEvent.click(chip('$100+'))
    fireEvent.click(screen.getByRole('tab', { name: /Breakouts/ }))
    expect(marketRows()).toHaveLength(0)
    expect(screen.getByText('No cards match these filters.')).toBeTruthy()
  })

  it('pages the filtered list: "Show N more" counts matching cards only', () => {
    const many = {
      ...market,
      gainers: [
        ...Array.from({ length: 14 }, (_, i) => marketMover({ printingId: `e${i}`, displayName: `Expensive ${i}`, pAtSignal: 50 })),
        ...Array.from({ length: 5 }, (_, i) => marketMover({ printingId: `c${i}`, displayName: `Bulk ${i}`, pAtSignal: 1 })),
      ],
    }
    render(<DailyMoversView signedIn={false} userMovers={null} market={many} error={null} />)
    fireEvent.click(chip('$20+'))
    expect(screen.getByRole('button', { name: 'Show 2 more' })).toBeTruthy()
  })
})

describe('/daily market list — "Sort by"', () => {
  const market: MarketMoversDTO = {
    asOfDate: '2026-09-18', totalCount: 6,
    gainers: [
      marketMover({ printingId: 'a', displayName: 'Cheap New', set: 'hnt', pAtSignal: 5, pctChange: 150 }),
      marketMover({ printingId: 'b', displayName: 'Pricey Old', set: 'wtr', pAtSignal: 400, pctChange: 15 }),
      marketMover({ printingId: 'c', displayName: 'Mid Mid', set: 'dtd', pAtSignal: 90, pctChange: 60 }),
    ],
    breakouts: [marketMover({ printingId: 'x', displayName: 'Breakout Card', signalType: 'breakout' })],
    steadyRisers: [],
    decliners: [
      marketMover({ printingId: 'd1', displayName: 'Small Drop', signalType: 'top_decliner', pctChange: -5, dollarChange: -1 }),
      marketMover({ printingId: 'd2', displayName: 'Big Drop', signalType: 'top_decliner', pctChange: -40, dollarChange: -9 }),
    ],
  }
  const sortBy = (label: string) => {
    const select = screen.getByRole('combobox', { name: 'Sort by' }) as HTMLSelectElement
    const option = [...select.options].find((o) => o.textContent === label)
    if (!option) throw new Error(`no sort option "${label}"`)
    fireEvent.change(select, { target: { value: option.value } })
  }

  it('keeps the signal ranking until a sort is picked', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    expect(marketNames()).toEqual(['Cheap New', 'Pricey Old', 'Mid Mid'])
  })

  it('sorts by price, either way', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    sortBy('Highest price')
    expect(marketNames()).toEqual(['Pricey Old', 'Mid Mid', 'Cheap New'])
    sortBy('Lowest price')
    expect(marketNames()).toEqual(['Cheap New', 'Mid Mid', 'Pricey Old'])
  })

  it('sorts by biggest % change, newest set and name', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    sortBy('Biggest % change')
    expect(marketNames()).toEqual(['Cheap New', 'Mid Mid', 'Pricey Old'])
    sortBy('Newest set')
    expect(marketNames()).toEqual(['Cheap New', 'Mid Mid', 'Pricey Old'])
    sortBy('Name A–Z')
    expect(marketNames()).toEqual(['Cheap New', 'Mid Mid', 'Pricey Old'])
    sortBy('Default order')
    expect(marketNames()).toEqual(['Cheap New', 'Pricey Old', 'Mid Mid'])
  })

  it('puts the biggest DROP first when sorting decliners by % change', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    fireEvent.click(screen.getByRole('tab', { name: /Top Decliners/ }))
    sortBy('Biggest % change')
    expect(marketNames()).toEqual(['Big Drop', 'Small Drop'])
  })

  it('sorts the full list, not just the first page', () => {
    const many = { ...market, gainers: Array.from({ length: 14 }, (_, i) => marketMover({ printingId: `g${i}`, displayName: `G${i}`, pAtSignal: i })) }
    render(<DailyMoversView signedIn={false} userMovers={null} market={many} error={null} />)
    sortBy('Highest price')
    expect(marketNames()[0]).toBe('G13')
  })

  it('resets to the signal ranking when switching tabs', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    sortBy('Highest price')
    fireEvent.click(screen.getByRole('tab', { name: /Breakouts/ }))
    fireEvent.click(screen.getByRole('tab', { name: /Top Gainers/ }))
    expect(marketNames()).toEqual(['Cheap New', 'Pricey Old', 'Mid Mid'])
    expect((screen.getByRole('combobox', { name: 'Sort by' }) as HTMLSelectElement).value).toBe('default')
  })
})

// The headline is last night only, and a steady riser that is just still on the
// list (a 30-day signal: Shelter from the Storm sat at $347.00 for two weeks and
// headlined every day) is collapsed instead of shown as news.
describe('/daily — last night first, repeats collapsed', () => {
  const shelterRepeat = userMover({
    printingId: 'shelter', displayName: 'Shelter from the Storm', signalType: 'steady_riser',
    pAtSignal: 347, refPrice: 278.59, dollarChange: 68.41, pctChange: 24.6, dollarImpact: 136.82,
    streakDays: 10, isNews: false, flatSince: '2026-11-16',
  })
  const onlyRepeat: MoversInCollectionDTO = {
    asOfDate: '2026-11-27', totalCount: 1, totalImpact: 136.82, dayImpact: 0, dayCount: 0,
    gainers: [], decliners: [], breakouts: [], steadyRisers: [shelterRepeat],
  }

  it('says your cards were quiet last night instead of headlining a 30-day number', () => {
    render(<DailyMoversView signedIn={true} userMovers={onlyRepeat} market={marketDto([])} error={null} />)
    const summary = screen.getByTestId('movers-summary').textContent ?? ''
    expect(summary).toMatch(/quiet last night/i)
    expect(summary).not.toContain('136.82')
  })

  it('headlines last night\'s change across the cards that moved', () => {
    const day: MoversInCollectionDTO = { ...onlyRepeat, totalCount: 2, dayImpact: 7.5, dayCount: 1, gainers: [userMover({ dollarImpact: 7.5 })] }
    render(<DailyMoversView signedIn={true} userMovers={day} market={marketDto([])} error={null} />)
    expect(screen.getByTestId('movers-summary').textContent).toMatch(/\+\$7\.50\s*last night across 1 card in your collection/)
  })

  it('collapses a repeat steady riser into "Still climbing" with its streak and flat price', () => {
    render(<DailyMoversView signedIn={true} userMovers={onlyRepeat} market={marketDto([])} error={null} />)
    expect(screen.queryAllByTestId('mover-row')).toHaveLength(0)
    const still = screen.getByTestId('still-climbing')
    expect(still.textContent).toContain('Still climbing')
    expect(still.textContent).toContain('Shelter from the Storm')
    expect(still.textContent).toMatch(/day 10/)
    expect(still.textContent).toMatch(/flat at \$347\.00 since Nov 16/)
  })

  it('splits your cards into last night and the last 30 days', () => {
    const both: MoversInCollectionDTO = {
      ...onlyRepeat, totalCount: 2, dayImpact: 5, dayCount: 1,
      gainers: [userMover()],
      breakouts: [userMover({ printingId: 'vig', displayName: 'Vigor', signalType: 'breakout' })],
    }
    render(<DailyMoversView signedIn={true} userMovers={both} market={marketDto([])} error={null} />)
    expect(screen.getByRole('heading', { name: 'Last night' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Over the last 30 days' })).toBeTruthy()
  })

  it('in the market Steady Risers tab, news stays a row and repeats collapse', () => {
    const market: MarketMoversDTO = {
      asOfDate: '2026-11-27', totalCount: 2, gainers: [], decliners: [], breakouts: [],
      steadyRisers: [
        marketMover({ printingId: 'new', displayName: 'Fresh Riser', signalType: 'steady_riser', streakDays: 1, isNews: true, flatSince: null }),
        marketMover({ printingId: 'old', displayName: 'Old Riser', signalType: 'steady_riser', pAtSignal: 40, streakDays: 7, isNews: false, flatSince: '2026-11-20' }),
      ],
    }
    render(<DailyMoversView signedIn={false} userMovers={null} market={market} error={null} />)
    expect(screen.getAllByRole('link', { name: /Fresh Riser/ }).length).toBeGreaterThan(0)
    const still = screen.getByTestId('still-climbing')
    expect(still.textContent).toContain('Old Riser')
    expect(still.textContent).toMatch(/day 7/)
  })
});

describe('/daily ticker', () => {
  const decliner = marketMover({
    printingId: 'p2', displayName: 'Command and Conquer', signalType: 'top_decliner',
    pAtSignal: 60, refPrice: 100, dollarChange: -40, pctChange: -40,
  })
  const withDecliner: MarketMoversDTO = { ...marketDto([marketMover()]), totalCount: 2, decliners: [decliner] }

  beforeEach(() => { window.localStorage.clear() })

  it("shows last night's movers with price and change, linked to the printing", () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={withDecliner} error={null} />)
    const ticker = screen.getByTestId('price-ticker')
    const links = within(ticker).getAllByRole('link')
    // Biggest move first; the looping duplicate is hidden from assistive tech.
    expect(links.map((l) => l.textContent)).toEqual([
      expect.stringMatching(/Command and Conquer.*\$60\.00.*-40%/),
      expect.stringMatching(/Enlightened Strike.*\$12\.50.*\+25%/),
    ])
    expect(links[0]).toHaveAttribute('href', '/printing/p2')
  })

  it('still shows the cards you own (the ticker is the whole market)', () => {
    const mine: MoversInCollectionDTO = {
      asOfDate: '2026-09-18', totalCount: 1, totalImpact: 5, dayImpact: 5, dayCount: 1,
      gainers: [userMover()], decliners: [], breakouts: [], steadyRisers: [],
    }
    render(<DailyMoversView signedIn={true} userMovers={mine} market={marketDto([marketMover()])} error={null} />)
    expect(within(screen.getByTestId('price-ticker')).getAllByRole('link')).toHaveLength(1)
  })

  it('keeps the TCGplayer affiliate message on the page, under the ticker', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={withDecliner} error={null} />)
    const disclosure = screen.getByText(/affiliate tracking/)
    expect(screen.getByTestId('price-ticker').compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is absent when nothing moved in the last 24 hours', () => {
    const quiet: MarketMoversDTO = {
      ...marketDto([]), breakouts: [marketMover({ signalType: 'breakout' })],
    }
    render(<DailyMoversView signedIn={false} userMovers={null} market={quiet} error={null} />)
    expect(screen.queryByTestId('price-ticker')).toBeNull()
  })

  it('shows the card image under a ticker item while the mouse is over it', () => {
    const pictured = marketDto([marketMover({ imageUrl: 'https://img.test/es.webp' })])
    render(<DailyMoversView signedIn={false} userMovers={null} market={pictured} error={null} />)
    const ticker = screen.getByTestId('price-ticker')
    const item = within(ticker).getByRole('link')
    expect(within(ticker).queryByTestId('card-preview')).toBeNull()
    fireEvent.mouseEnter(item)
    expect(within(ticker).getByTestId('card-preview').querySelector('img')).toHaveAttribute('src', 'https://img.test/es.webp')
    fireEvent.mouseLeave(item)
    expect(within(ticker).queryByTestId('card-preview')).toBeNull()
  })

  it('shows no preview for a ticker item without an image', () => {
    render(<DailyMoversView signedIn={false} userMovers={null} market={marketDto([marketMover()])} error={null} />)
    const ticker = screen.getByTestId('price-ticker')
    fireEvent.mouseEnter(within(ticker).getByRole('link'))
    expect(within(ticker).queryByTestId('card-preview')).toBeNull()
  })

  it('can be paused, and stays paused on the next visit', () => {
    const { unmount } = render(<DailyMoversView signedIn={false} userMovers={null} market={withDecliner} error={null} />)
    expect(screen.getByTestId('price-ticker')).toHaveAttribute('data-paused', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Pause price ticker' }))
    expect(screen.getByTestId('price-ticker')).toHaveAttribute('data-paused', 'true')
    unmount()

    render(<DailyMoversView signedIn={false} userMovers={null} market={withDecliner} error={null} />)
    expect(screen.getByTestId('price-ticker')).toHaveAttribute('data-paused', 'true')
    expect(screen.getByRole('button', { name: 'Play price ticker' })).toBeTruthy()
  })
})
