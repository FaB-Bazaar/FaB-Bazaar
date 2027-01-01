import { describe, it, expect } from 'vitest';
import {
  THEMES, HERO_GUIDES, PLAYSTYLES, themeQuery, heroQuery, heroTrailQuery,
  guidesForPlaystyle, trailPatch, visibleThemeTags,
} from './supersets';
import { KEYWORDS } from '@/lib/fab-constants/keywords';
import { resolveHeroShorthand } from '@/lib/fab-constants/heroes';
import { normalizeGroupQuery } from '@/lib/card-groups/group-rules';
import { DEFAULT_OPT_STATE } from '@/lib/search/opt-url-state';

const allTrails = [
  ...THEMES.flatMap((t) => t.trails.map((trail) => ({ where: t.id, query: trail.query }))),
  ...HERO_GUIDES.flatMap((g) => g.trails.map((trail) => ({ where: g.hero, query: heroTrailQuery(g, trail) }))),
];

describe('themes', () => {
  it('have unique ids and something to open', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    for (const t of THEMES) expect(t.tags.length + t.trails.length, t.id).toBeGreaterThan(0);
  });

  it('opens a theme as an any-of-these-tags search', () => {
    expect(themeQuery({ tags: ['boost', 'chain-extender'] })).toBe('tags=boost%2Cchain-extender');
  });

  it('shows only the tags that exist on this site, in the theme order', () => {
    const theme = { tags: ['boost', 'not-made-yet', 'tutor'] };
    expect(visibleThemeTags(theme, new Set(['tutor', 'boost']))).toEqual(['boost', 'tutor']);
  });
});

describe('hero guides', () => {
  it('name a hero the search understands, once each', () => {
    expect(new Set(HERO_GUIDES.map((g) => g.hero)).size).toBe(HERO_GUIDES.length);
    for (const g of HERO_GUIDES) expect(resolveHeroShorthand(g.hero), g.hero).not.toBeNull();
  });

  it('use only the known playstyles, at least one each', () => {
    const known = new Set(PLAYSTYLES.map((p) => p.id));
    for (const g of HERO_GUIDES) {
      expect(g.playstyles.length, g.hero).toBeGreaterThan(0);
      for (const p of g.playstyles) expect(known.has(p), `${g.hero}: ${p}`).toBe(true);
    }
  });

  it('every playstyle leads to at least one hero', () => {
    for (const p of PLAYSTYLES) expect(guidesForPlaystyle(p.id).length, p.id).toBeGreaterThan(0);
  });

  it('opens a hero as the cards that hero can play', () => {
    expect(heroQuery({ hero: 'maxx' })).toBe('q=hero%3Amaxx');
  });

  it('narrows a hero trail to that hero', () => {
    expect(heroTrailQuery({ hero: 'maxx' }, { query: 'keywords=boost' })).toBe('keywords=boost&q=hero%3Amaxx');
  });
});

describe('every trail', () => {
  it('is a search /tags can store and re-open unchanged', () => {
    for (const t of allTrails) expect(normalizeGroupQuery(t.query), `${t.where}: ${t.query}`).toBe(t.query);
  });

  it('filters on real keywords only', () => {
    const known = new Set<string>(KEYWORDS);
    for (const t of allTrails) {
      const kws = new URLSearchParams(t.query).get('keywords');
      for (const kw of kws ? kws.split(',') : []) expect(known.has(kw), `${t.where}: ${kw}`).toBe(true);
    }
  });
});

describe('trailPatch', () => {
  it('replaces the filters on screen, keeping nothing from the last search', () => {
    const patch = trailPatch('keywords=boost&q=hero%3Amaxx');
    expect(patch.selectedKeywords).toEqual(['boost']);
    expect(patch.query).toBe('hero:maxx');
    expect(patch.selectedFacets).toEqual(DEFAULT_OPT_STATE.selectedFacets);
    expect(patch.selectedClasses).toEqual([]);
  });
});
