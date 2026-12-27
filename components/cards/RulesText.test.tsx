// Card rules text is stored as markup (**bold**, _italic_, {br}, {p}…). Every
// surface that shows it goes through these two components — never raw.
import React from 'react'
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { RulesInline, RulesText } from './RulesText'

// ARC054 Take Aim, as the search API returns it.
const TAKE_AIM =
  'The next Ranger attack action card you play this turn, gains +3{p}.\n**Reload** _(If you have no cards in your arsenal, you may put a card from your hand face down into your arsenal.)_{br}**Go again**'

describe('RulesText', () => {
  it('renders a paragraph per line, with bold keywords, italic reminder text and stat icons', () => {
    const { container } = render(<RulesText text={TAKE_AIM} />)
    expect(container.querySelectorAll('p')).toHaveLength(3)
    expect([...container.querySelectorAll('strong')].map((s) => s.textContent)).toEqual(['Reload', 'Go again'])
    expect(container.querySelector('em')?.textContent).toMatch(/^\(If you have no cards/)
    expect(container.querySelector('img[alt="power"]')).not.toBeNull()
    for (const raw of ['**', '{br}', '{p}', '_(']) expect(container.textContent).not.toContain(raw)
  })
})

describe('RulesInline', () => {
  it('renders the same markup on one line, for a clamped excerpt', () => {
    const { container } = render(<RulesInline text={TAKE_AIM} />)
    expect(container.querySelectorAll('p')).toHaveLength(0)
    expect([...container.querySelectorAll('strong')].map((s) => s.textContent)).toEqual(['Reload', 'Go again'])
    expect(container.querySelector('img[alt="power"]')).not.toBeNull()
    for (const raw of ['**', '{br}', '{p}', '_(']) expect(container.textContent).not.toContain(raw)
  })

  it('keeps a space where a line break was, so sentences do not run together', () => {
    const { container } = render(<RulesInline text={TAKE_AIM} />)
    expect(container.textContent).toContain('. Reload (If')
    expect(container.textContent).toContain('arsenal.) Go again')
  })

  it('leaves a token it has no icon for as written', () => {
    const { container } = render(<RulesInline text="**Action** -- {r}, {t}: draw" />)
    expect(container.textContent).toContain('{t}')
    expect(container.querySelector('img[alt="resource"]')).not.toBeNull()
  })
})
