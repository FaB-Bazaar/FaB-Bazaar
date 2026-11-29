import { describe, it, expect } from 'vitest'
import { sortFocusCards, FOCUS_SORT_OPTIONS, type FocusSortCard } from './focus-sort'

// Deck order as the overlay collects it: pitch sections (red, yellow, blue).
const c = (name: string, pitch: number | null, extra: Partial<FocusSortCard> = {}) =>
  ({ name, pitch, cost: 0, power: 0, count: 1, tcgLow: undefined, ...extra })
const deck = [
  c('T-Bone', 1, { cost: 1, power: 6, count: 3, tcgLow: 0.1 }),
  c('Crankshaft', 1, { cost: 2, power: 5, count: 3, tcgLow: 0.05 }),
  c('Crankshaft', 2, { cost: 2, power: 4, count: 1, tcgLow: 2 }),
  c('Zipper Hit', 2, { cost: 0, power: 3, count: 2, tcgLow: undefined }),
  c('T-Bone', 3, { cost: 1, power: 4, count: 2, tcgLow: 0.5 }),
]
const label = (xs: FocusSortCard[]) => xs.map(x => `${x.name}/${x.pitch}`)

describe('sortFocusCards', () => {
  it('grouped (default): same name together, red→blue, names in first-seen order', () => {
    expect(label(sortFocusCards(deck, 'grouped'))).toEqual(
      ['T-Bone/1', 'T-Bone/3', 'Crankshaft/1', 'Crankshaft/2', 'Zipper Hit/2'])
  })

  it('pitch: keeps the deck section order untouched', () => {
    expect(label(sortFocusCards(deck, 'pitch'))).toEqual(label(deck))
  })

  it('name: A–Z, then pitch', () => {
    expect(label(sortFocusCards(deck, 'name'))).toEqual(
      ['Crankshaft/1', 'Crankshaft/2', 'T-Bone/1', 'T-Bone/3', 'Zipper Hit/2'])
  })

  it('cost: low→high, ties keep the grouped order', () => {
    expect(label(sortFocusCards(deck, 'cost'))).toEqual(
      ['Zipper Hit/2', 'T-Bone/1', 'T-Bone/3', 'Crankshaft/1', 'Crankshaft/2'])
  })

  it('power: high→low', () => {
    expect(label(sortFocusCards(deck, 'power'))).toEqual(
      ['T-Bone/1', 'Crankshaft/1', 'T-Bone/3', 'Crankshaft/2', 'Zipper Hit/2'])
  })

  it('copies: most first, ties keep the grouped order', () => {
    expect(label(sortFocusCards(deck, 'count'))).toEqual(
      ['T-Bone/1', 'Crankshaft/1', 'T-Bone/3', 'Zipper Hit/2', 'Crankshaft/2'])
  })

  it('price: high→low by TCG low, unpriced last', () => {
    expect(label(sortFocusCards(deck, 'price'))).toEqual(
      ['Crankshaft/2', 'T-Bone/3', 'T-Bone/1', 'Crankshaft/1', 'Zipper Hit/2'])
  })

  it('never mutates its input', () => {
    const before = label(deck)
    sortFocusCards(deck, 'name')
    expect(label(deck)).toEqual(before)
  })

  it('lists "Group by card" first as the default option', () => {
    expect(FOCUS_SORT_OPTIONS[0].value).toBe('grouped')
  })
})
