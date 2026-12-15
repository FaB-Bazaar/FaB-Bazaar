/**
 * Unit tests for the shared filter-facet descriptor builder used by /opt and
 * /tags. Asserts descriptor keys/counts only — popover bodies are JSX
 * rendered by the consuming pages (covered by their e2e specs).
 */
import { describe, it, expect, vi } from 'vitest';
import { buildFilterFacets } from './card-filter-facets';
import { DEFAULT_OPT_STATE, type OptUiState } from '@/lib/search/opt-url-state';

const state = (over: Partial<OptUiState> = {}): OptUiState => ({ ...DEFAULT_OPT_STATE, ...over });
const build = (s: OptUiState, opts: { exclude?: string[]; hideHeroAges?: boolean; slotChips?: boolean } = {}) =>
  buildFilterFacets({ state: s, dispatch: vi.fn(), availablePacks: [], facetDefs: [], ...opts });

describe('buildFilterFacets', () => {
  it('returns every facet key in the canonical order', () => {
    expect(build(state()).map((f) => f.key)).toEqual([
      'pitch', 'type', 'class', 'talent', 'keywords', 'facets', 'foiling',
      'rarity', 'stats', 'price', 'sets', 'more', 'language',
    ]);
  });

  it('reflects selections in the per-facet counts', () => {
    const facets = build(state({
      selectedPitch: [1, 3],
      selectedClasses: ['ninja'],
      selectedFacets: ['tutor', 'evasive'],
      costMin: '2',
      selectedSets: ['wtr'],
      selectedFoilings: ['r'],
    }));
    const count = (key: string) => facets.find((f) => f.key === key)!.count;
    expect(count('pitch')).toBe(2);
    expect(count('class')).toBe(1);
    expect(count('facets')).toBe(2);
    expect(count('stats')).toBe(1);
    expect(count('sets')).toBe(1);
    expect(count('foiling')).toBe(1);
    expect(count('more')).toBe(0); // Format + Edition only
    expect(count('keywords')).toBe(0);
  });

  it('omits excluded keys (card-facets hides the facets popover — its rail owns them)', () => {
    const keys = build(state(), { exclude: ['facets', 'language'] }).map((f) => f.key);
    expect(keys).not.toContain('facets');
    expect(keys).not.toContain('language');
    expect(keys).toContain('pitch');
  });

  it('hideHeroAges drops the Hero sub-section and its count contribution', () => {
    // Deck-add dialog: hero age is irrelevant (the deck's hero is fixed).
    const facets = build(state({ selectedHeroAges: ['young'], selectedType: 'attack' }), { hideHeroAges: true });
    const type = facets.find((f) => f.key === 'type')!;
    expect(type.count).toBe(1); // selectedType only — heroAges not counted
    // The Hero sub-section heading is not rendered in the body.
    const { renderToStaticMarkup } = require('react-dom/server');
    expect(renderToStaticMarkup(type.body)).not.toContain('>Hero<');
  });

  it('counts default language as zero (["en"] is the default)', () => {
    expect(build(state()).find((f) => f.key === 'language')!.count).toBe(0);
    expect(build(state({ selectedLanguages: ['en', 'fr'] })).find((f) => f.key === 'language')!.count).toBe(2);
  });
});

describe('Foiling has its own button; Format lives under More', () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const body = (key: string) => renderToStaticMarkup(build(state()).find((f) => f.key === key)!.body);

  it('lists the finishes in order, Gold last', () => {
    const html = body('foiling');
    const at = ['Non-foil', 'Rainbow Foil', 'Cold Foil', 'Marvel', 'EA', 'Gold Foil'].map((l) => html.indexOf(l));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('More offers Format and counts it', () => {
    expect(body('more')).toContain('Silver Age');
    expect(build(state({ selectedFormat: 'cc' })).find((f) => f.key === 'more')!.count).toBe(1);
  });
});

describe('equipment Slot facet (deck-add dialog, equipment zone)', () => {
  it('is absent by default (/opt and /tags keep their canonical facet list)', () => {
    expect(build(state()).map((f) => f.key)).not.toContain('slot');
  });

  it('slotChips inserts a Slot facet right after Type and counts the selected slots', () => {
    const keys = build(state({ selectedSlots: ['arms', '2h'] }), { slotChips: true }).map((f) => f.key);
    expect(keys.indexOf('slot')).toBe(keys.indexOf('type') + 1);
    const slot = build(state({ selectedSlots: ['arms', '2h'] }), { slotChips: true }).find((f) => f.key === 'slot')!;
    expect(slot.label).toBe('Slot');
    expect(slot.count).toBe(2);
  });

  it('the Slot facet survives the equipment zone excluding type + pitch', () => {
    const keys = build(state(), { slotChips: true, exclude: ['type', 'pitch'] }).map((f) => f.key);
    expect(keys[0]).toBe('slot');
  });
});
