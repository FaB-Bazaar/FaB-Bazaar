// lib/fab-constants/heroes.test.ts
//
// Contract + structural tests pinning the public surface of the heroes module.
// Phase 1: contract (should be green against the current monolith).
// Phase 2 (appended): structural (red until heroes-rosters.ts / heroes-meta.ts exist).

import { describe, it, expect } from 'vitest';

// ---------- Phase 1: direct module under test ----------
import * as HeroesModule from './heroes';
import * as FabConstantsBarrel from './index';

import {
  HERO_NICKNAMES,
  HERO_INFO,
  YOUNG_HERO_INFO,
  TALISHAR_HERO_IDS,
  TALISHAR_HERO_SLUGS,
  getTalisharHeroSlug,
  LIVING_LEGEND_POINTS,
  LIVING_LEGEND_THRESHOLD,
  LIVING_LEGEND_POINTS_UPDATED_AT,
  LIVING_LEGEND_POINTS_SOURCE_LABEL,
  HERO_MARVEL_PRINTING_IDS,
  getHeroInfo,
  getHeroesGroupedByClass,
  getYoungHeroesGroupedByClass,
  getAllClasses,
  normalizeHeroName,
  normalizeClassName,
  toHeroDisplayName,
  getHeroesByFormatDetailed,
  validateHeroFormatLegality,
  getLivingLegendPoints,
  isLivingLegendGraduated,
} from './heroes';

describe('heroes.ts — export presence (from ./heroes)', () => {
  const expectedNames = [
    // constants / records
    'HERO_NICKNAMES',
    'HERO_INFO',
    'YOUNG_HERO_INFO',
    'TALISHAR_HERO_IDS',
    'TALISHAR_HERO_SLUGS',
    'LIVING_LEGEND_POINTS',
    'LIVING_LEGEND_THRESHOLD',
    'LIVING_LEGEND_POINTS_UPDATED_AT',
    'LIVING_LEGEND_POINTS_SOURCE_LABEL',
    'HERO_MARVEL_PRINTING_IDS',
    // functions
    'getTalisharHeroSlug',
    'getHeroInfo',
    'getHeroesGroupedByClass',
    'getYoungHeroesGroupedByClass',
    'getAllClasses',
    'normalizeHeroName',
    'normalizeClassName',
    'toHeroDisplayName',
    'getHeroesByFormatDetailed',
    'getLivingLegendPoints',
    'isLivingLegendGraduated',
  ];

  it.each(expectedNames)('exports %s', (name) => {
    expect(HeroesModule).toHaveProperty(name);
  });
});

describe('heroes.ts — export presence (via @/lib/fab-constants barrel)', () => {
  // Barrel historically re-exports the canonical public set. LIVING_LEGEND_*
  // and HERO_MARVEL_PRINTING_IDS are intentionally NOT re-exported through
  // the barrel (consumers import them directly).
  const barrelExports = [
    'HERO_NICKNAMES',
    'HERO_INFO',
    'YOUNG_HERO_INFO',
    'TALISHAR_HERO_IDS',
    'TALISHAR_HERO_SLUGS',
    'getTalisharHeroSlug',
    'getHeroInfo',
    'getHeroesGroupedByClass',
    'getYoungHeroesGroupedByClass',
    'getAllClasses',
    'normalizeHeroName',
    'normalizeClassName',
    'toHeroDisplayName',
    'getHeroesByFormatDetailed',
  ];

  it.each(barrelExports)('barrel re-exports %s', (name) => {
    expect(FabConstantsBarrel).toHaveProperty(name);
  });
});

describe('HERO_NICKNAMES', () => {
  it('resolves known nicknames to full names', () => {
    expect(HERO_NICKNAMES['dori']).toBe('Dorinthea Ironsong');
    expect(HERO_NICKNAMES['slippy']).toBe('Arakni, 5L!p3d 7hRu 7h3 cR4X');
    expect(HERO_NICKNAMES['rhinar']).toBe('Rhinar, Reckless Rampage');
  });
});

describe('toHeroDisplayName', () => {
  it('returns the canonical nickname-map name when the short name is known', () => {
    expect(toHeroDisplayName('dash i/o', 'dashio')).toBe('Dash I/O');
    expect(toHeroDisplayName('cindra, dracai of retribution', 'cindra')).toBe('Cindra, Dracai of Retribution');
  });

  it('title-cases fallback names but keeps connectives lowercase', () => {
    // Heroes whose shortName has no nickname entry fall back to title-casing;
    // "Web Of Deceit" (capital Of) read as a glitch next to nickname-mapped
    // names like "Warden of Thorns" in the Volzar hero pickers.
    expect(toHeroDisplayName('arakni, web of deceit')).toBe('Arakni, Web of Deceit');
    expect(toHeroDisplayName('azalea, ace in the hole')).toBe('Azalea, Ace in the Hole');
  });
});

describe('HERO_INFO', () => {
  it('has expected shape for a representative hero', () => {
    const rhinar = HERO_INFO['rhinar, reckless rampage'];
    expect(rhinar).toBeDefined();
    expect(rhinar.classes).toEqual(['brute']);
    expect(rhinar.talents).toEqual([]);
    expect(rhinar.shortName).toBe('rhinar');
    expect(typeof rhinar.cardUniqueId).toBe('string');
  });

  it('captures essences for elemental heroes', () => {
    const oldhim = HERO_INFO['oldhim, grandfather of eternity'];
    expect(oldhim.classes).toEqual(['guardian']);
    expect(oldhim.talents).toEqual(['elemental']);
    expect(oldhim.essences).toEqual(['earth', 'ice']);
  });

  it('has multi-class talents where applicable', () => {
    const cindra = HERO_INFO['cindra, dracai of retribution'];
    expect(cindra.classes).toEqual(['ninja']);
    expect(cindra.talents).toEqual(['royal', 'draconic']);
  });
});

describe('YOUNG_HERO_INFO', () => {
  it('has expected shape for young dorinthea', () => {
    const dori = YOUNG_HERO_INFO['dorinthea'];
    expect(dori).toBeDefined();
    expect(dori.classes).toEqual(['warrior']);
    expect(dori.shortName).toBe('dorinthea');
  });

  it('includes young-only heroes not present in adult roster', () => {
    expect(YOUNG_HERO_INFO['scurv, stowaway']).toBeDefined();
    expect(HERO_INFO['scurv, stowaway']).toBeUndefined();
  });
});

describe('TALISHAR_HERO_IDS', () => {
  it('maps canonical hero keys to Talishar collector numbers', () => {
    expect(TALISHAR_HERO_IDS['rhinar, reckless rampage']).toBe('WTR001');
    expect(TALISHAR_HERO_IDS['dorinthea ironsong']).toBe('WTR113');
    expect(TALISHAR_HERO_IDS['dorinthea']).toBe('WTR114');
  });

  it('includes the OMN ("Omni") heroes — collector numbers', () => {
    // Zyggy
    expect(TALISHAR_HERO_IDS['zyggy starlight']).toBe('OMN001');
    expect(TALISHAR_HERO_IDS['zyggy']).toBe('OMN002');
    // Aurora (adult / young)
    expect(TALISHAR_HERO_IDS['aurora, legacy of tempest']).toBe('OMN047');
    expect(TALISHAR_HERO_IDS['aurora, emissary of lightning']).toBe('OMN048');
    // Oscilio (adult / young)
    expect(TALISHAR_HERO_IDS['oscilio, forked continuum']).toBe('OMN094');
    expect(TALISHAR_HERO_IDS['oscilio, scion of the third age']).toBe('OMN095');
  });

  it('includes newer heroes synced from Talishar-FE (canonical set codes, not HER reprints)', () => {
    expect(TALISHAR_HERO_IDS['blaze, firemind']).toBe('HER117');
    expect(TALISHAR_HERO_IDS['dorinthea, quicksilver prodigy']).toBe('DVR001');
    expect(TALISHAR_HERO_IDS['professor teklovossen']).toBe('TCC001');
    expect(TALISHAR_HERO_IDS['brevant, civic protector']).toBe('TCC027');
    expect(TALISHAR_HERO_IDS['melody, sing-along']).toBe('TCC049');
    expect(TALISHAR_HERO_IDS['shiyana, diamond gemini']).toBe('CRU097');
    expect(TALISHAR_HERO_IDS['chane']).toBe('MON154');
  });

  it('includes Baalghor, Omen of the End (young — IAR159)', () => {
    expect(TALISHAR_HERO_IDS['baalghor, omen of the end']).toBe('IAR159');
  });
});

describe('TALISHAR_HERO_SLUGS', () => {
  it('maps canonical hero keys to exact Talishar slug identifiers', () => {
    expect(TALISHAR_HERO_SLUGS['rhinar, reckless rampage']).toBe('rhinar_reckless_rampage');
    expect(TALISHAR_HERO_SLUGS['dorinthea ironsong']).toBe('dorinthea_ironsong');
    expect(TALISHAR_HERO_SLUGS['dorinthea']).toBe('dorinthea');
  });

  it('matches the Talishar engine canonical IDs (which strip special chars like / and !)', () => {
    expect(TALISHAR_HERO_SLUGS['dash i/o']).toBe('dash_io');
    expect(TALISHAR_HERO_SLUGS['arakni, 5l!p3d 7hru 7h3 cr4x']).toBe('arakni_5lp3d_7hru_7h3_cr4x');
    expect(TALISHAR_HERO_SLUGS['jarl vetreiði']).toBe('jarl_vetreidi');
    expect(TALISHAR_HERO_SLUGS['kayo, strong-arm']).toBe('kayo_strong-arm');
  });

  it('includes the OMN ("Omni") hero slugs (deck export hero identifier)', () => {
    expect(TALISHAR_HERO_SLUGS['zyggy starlight']).toBe('zyggy_starlight');
    expect(TALISHAR_HERO_SLUGS['zyggy']).toBe('zyggy');
    expect(TALISHAR_HERO_SLUGS['aurora, legacy of tempest']).toBe('aurora_legacy_of_tempest');
    expect(TALISHAR_HERO_SLUGS['aurora, emissary of lightning']).toBe('aurora_emissary_of_lightning');
    expect(TALISHAR_HERO_SLUGS['oscilio, forked continuum']).toBe('oscilio_forked_continuum');
    expect(TALISHAR_HERO_SLUGS['oscilio, scion of the third age']).toBe('oscilio_scion_of_the_third_age');
    expect(TALISHAR_HERO_SLUGS['baalghor, omen of the end']).toBe('baalghor_omen_of_the_end');
  });

  it('getTalisharHeroSlug is case-insensitive', () => {
    expect(getTalisharHeroSlug('Dash I/O')).toBe('dash_io');
    expect(getTalisharHeroSlug('RHINAR')).toBe('rhinar');
  });

  it('getTalisharHeroSlug returns null for unknown heroes', () => {
    expect(getTalisharHeroSlug('nonexistent hero')).toBeNull();
  });
});

describe('LIVING_LEGEND_POINTS', () => {
  it('exposes a threshold of 1000 points', () => {
    expect(LIVING_LEGEND_THRESHOLD).toBe(1000);
  });

  it('has a string-formatted updated-at snapshot label', () => {
    expect(typeof LIVING_LEGEND_POINTS_UPDATED_AT).toBe('string');
    expect(LIVING_LEGEND_POINTS_UPDATED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof LIVING_LEGEND_POINTS_SOURCE_LABEL).toBe('string');
    expect(LIVING_LEGEND_POINTS_SOURCE_LABEL.length).toBeGreaterThan(0);
  });

  it('includes at least one graduated hero (≥ threshold)', () => {
    const starvo = LIVING_LEGEND_POINTS['bravo, star of the show'];
    expect(starvo).toBeGreaterThanOrEqual(LIVING_LEGEND_THRESHOLD);
  });

  it('includes at least one active-CC hero (< threshold)', () => {
    const cindra = LIVING_LEGEND_POINTS['cindra, dracai of retribution'];
    expect(cindra).toBeLessThan(LIVING_LEGEND_THRESHOLD);
  });

  it('heroes that graduated during IAR season are ≥ threshold', () => {
    for (const hero of [
      'kassai of the golden sand',
      'arakni, marionette',
      'fai, rising rebellion',
      'dash i/o',
      'oscilio, constella intelligence',
    ]) {
      expect(LIVING_LEGEND_POINTS[hero]).toBeGreaterThanOrEqual(LIVING_LEGEND_THRESHOLD);
    }
  });

  it('victor goldmane has graduated (≥ threshold)', () => {
    const victor = LIVING_LEGEND_POINTS['victor goldmane, high and mighty'];
    expect(victor).toBeGreaterThanOrEqual(LIVING_LEGEND_THRESHOLD);
  });
});

describe('HERO_MARVEL_PRINTING_IDS', () => {
  it('maps canonical hero keys to non-empty printing IDs', () => {
    const huntsman = HERO_MARVEL_PRINTING_IDS['arakni, huntsman'];
    expect(typeof huntsman).toBe('string');
    expect(huntsman.length).toBeGreaterThan(0);
  });
});

describe('getHeroInfo', () => {
  it('resolves by full canonical name (any casing)', () => {
    const info = getHeroInfo('Rhinar, Reckless Rampage');
    expect(info?.shortName).toBe('rhinar');
  });

  it('resolves by nickname', () => {
    const info = getHeroInfo('slippy');
    expect(info?.classes).toEqual(['assassin']);
  });

  it('resolves by shortName', () => {
    const info = getHeroInfo('dori');
    expect(info?.classes).toEqual(['warrior']);
  });

  it('returns null for unknown heroes', () => {
    expect(getHeroInfo('not-a-real-hero-xyz')).toBeNull();
  });
});

describe('normalizeHeroName / normalizeClassName', () => {
  it('normalizeHeroName returns canonical lowercase key for known heroes', () => {
    expect(normalizeHeroName('  Rhinar, Reckless Rampage  ')).toBe('rhinar, reckless rampage');
  });

  it('normalizeHeroName returns trimmed original for unknown input', () => {
    expect(normalizeHeroName('  unknown hero  ')).toBe('unknown hero');
  });

  it('normalizeHeroName returns null for null/empty input', () => {
    expect(normalizeHeroName(null)).toBeNull();
    expect(normalizeHeroName('')).toBeNull();
    expect(normalizeHeroName('   ')).toBeNull();
  });

  it('normalizeClassName lowercases + trims', () => {
    expect(normalizeClassName('  Brute  ')).toBe('brute');
    expect(normalizeClassName(null)).toBeNull();
    expect(normalizeClassName('')).toBeNull();
  });
});

describe('YOUNG_HERO_INFO essence data — must match adult-version essences', () => {
  // The DB stores hero essences as keyword strings ("essence of ice", "essence of earth and lightning").
  // YOUNG_HERO_INFO must mirror these so heroLegal essence enforcement doesn't over-reject elemental cards
  // for young heroes. Source of truth: cards table where isHero=true and keywords match "essence of%".
  const expected: Array<[string, string[]]> = [
    ['aurora', ['lightning']],
    ['terra', ['earth']],
    ['briar', ['earth', 'lightning']],
    ['florian', ['earth']],
    ['oldhim', ['earth', 'ice']],
    ['iyslander', ['ice']],
    ['lexi', ['ice', 'lightning']],
    ['oscilio', ['lightning']],
    ['verdance', ['earth']],
  ];

  for (const [name, essences] of expected) {
    it(`young hero "${name}" has essences: [${essences.join(', ')}]`, () => {
      const entry = YOUNG_HERO_INFO[name];
      expect(entry, `YOUNG_HERO_INFO['${name}'] missing`).toBeDefined();
      expect(entry.essences, `essences missing on ${name}`).toBeDefined();
      expect([...entry.essences!].sort()).toEqual([...essences].sort());
    });
  }
});

describe('validateHeroFormatLegality', () => {
  it('accepts a young hero in silver_age', () => {
    expect(validateHeroFormatLegality('kano', 'silver_age')).toEqual({ ok: true });
  });

  it('accepts a young hero in blitz', () => {
    expect(validateHeroFormatLegality('kano', 'blitz')).toEqual({ ok: true });
  });

  it('accepts an adult hero in cc', () => {
    expect(validateHeroFormatLegality('kano, dracai of aether', 'cc')).toEqual({ ok: true });
  });

  it('accepts an adult hero in ll', () => {
    expect(validateHeroFormatLegality('kano, dracai of aether', 'll')).toEqual({ ok: true });
  });

  it('rejects an adult hero in silver_age and points to the young name', () => {
    const result = validateHeroFormatLegality('kano, dracai of aether', 'silver_age');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/silver_age/i);
    expect(result.error).toMatch(/young/i);
    expect(result.error).toMatch(/kano/);
  });

  it('rejects a young hero in cc and points to the adult name', () => {
    const result = validateHeroFormatLegality('kano', 'cc');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/cc|classic constructed/i);
    expect(result.error).toMatch(/adult/i);
    expect(result.error).toMatch(/kano, dracai of aether/i);
  });

  it('returns ok when format is undefined (no constraint)', () => {
    expect(validateHeroFormatLegality('kano, dracai of aether', undefined)).toEqual({ ok: true });
  });

  it('returns ok for an unknown hero name (defer to other validation)', () => {
    expect(validateHeroFormatLegality('not-a-real-hero-xyz', 'silver_age')).toEqual({ ok: true });
  });

  it('is case-insensitive on the hero name', () => {
    expect(validateHeroFormatLegality('Kano, Dracai of Aether', 'silver_age').ok).toBe(false);
    expect(validateHeroFormatLegality('KANO', 'silver_age').ok).toBe(true);
  });

  it('resolves nicknames before deciding (e.g. "kano" nickname → young)', () => {
    expect(validateHeroFormatLegality('kano', 'silver_age').ok).toBe(true);
  });
});

describe('toHeroDisplayName', () => {
  it('uses HERO_NICKNAMES mapping when shortName provided', () => {
    expect(toHeroDisplayName('rhinar, reckless rampage', 'rhinar'))
      .toBe('Rhinar, Reckless Rampage');
  });

  it('title-cases the canonical key when no shortName is provided', () => {
    expect(toHeroDisplayName('dorinthea ironsong')).toBe('Dorinthea Ironsong');
  });
});

describe('getHeroesGroupedByClass / getYoungHeroesGroupedByClass', () => {
  it('groups adult heroes under properly-cased class names', () => {
    const grouped = getHeroesGroupedByClass();
    expect(grouped['Brute']).toContain('rhinar, reckless rampage');
    expect(grouped['Warrior']).toContain('dorinthea ironsong');
  });

  it('groups young heroes similarly', () => {
    const grouped = getYoungHeroesGroupedByClass();
    expect(grouped['Warrior']).toContain('dorinthea');
    expect(grouped['Thief']).toContain('scurv, stowaway');
  });

  it('returns sorted hero arrays within each class', () => {
    const grouped = getHeroesGroupedByClass();
    for (const heroes of Object.values(grouped)) {
      const sorted = [...heroes].sort();
      expect(heroes).toEqual(sorted);
    }
  });
});

describe('getAllClasses', () => {
  it('returns alphabetically-sorted adult classes', () => {
    const classes = getAllClasses();
    expect(classes).toContain('brute');
    expect(classes).toContain('warrior');
    const sorted = [...classes].sort();
    expect(classes).toEqual(sorted);
  });
});

describe('getLivingLegendPoints / isLivingLegendGraduated', () => {
  it('returns points for known heroes (any casing)', () => {
    expect(getLivingLegendPoints('Bravo, Star of the Show')).toBeGreaterThanOrEqual(1000);
    expect(getLivingLegendPoints('Cindra, Dracai of Retribution')).toBeLessThan(1000);
  });

  it('returns null for heroes with no LL points', () => {
    expect(getLivingLegendPoints('not-a-real-hero-xyz')).toBeNull();
  });

  it('isLivingLegendGraduated true for ≥ threshold, false otherwise', () => {
    expect(isLivingLegendGraduated('bravo, star of the show')).toBe(true);
    expect(isLivingLegendGraduated('victor goldmane, high and mighty')).toBe(true);
    expect(isLivingLegendGraduated('kassai of the golden sand')).toBe(true);
    expect(isLivingLegendGraduated('cindra, dracai of retribution')).toBe(false);
    expect(isLivingLegendGraduated('not-a-real-hero-xyz')).toBe(false);
  });
});

describe('marvel portrait URL construction is gone', () => {
  // The printing_id-keyed Cloudflare images were deleted — a helper that
  // constructs <CF_BASE>/<printing_id>/public can only emit dead URLs.
  // Marvel portraits resolve through lib/kits/marvel-portraits.ts instead.
  it('does not export getHeroMarvelImageUrl', () => {
    expect(HeroesModule).not.toHaveProperty('getHeroMarvelImageUrl');
  });
});

describe('getHeroesByFormatDetailed', () => {
  it('returns { adult, young } segmented rosters with display names', () => {
    const { adult, young } = getHeroesByFormatDetailed();
    const adultBrutes = adult['Brute'];
    expect(Array.isArray(adultBrutes)).toBe(true);
    const rhinar = adultBrutes.find(h => h.name === 'rhinar, reckless rampage');
    expect(rhinar).toBeDefined();
    expect(rhinar?.displayName).toBe('Rhinar, Reckless Rampage');
    expect(rhinar?.shortName).toBe('rhinar');

    const youngWarriors = young['Warrior'];
    expect(youngWarriors.some(h => h.name === 'dorinthea')).toBe(true);
  });
});

// ---------- Phase 2: structural tests (red until sibling files exist) ----------

describe('heroes-rosters.ts — owns roster data + class grouping', () => {
  it('exports HERO_INFO, YOUNG_HERO_INFO, and the grouping helpers', async () => {
    const rosters = await import('./heroes-rosters');
    const expected = [
      'HERO_INFO',
      'YOUNG_HERO_INFO',
      'getHeroesGroupedByClass',
      'getYoungHeroesGroupedByClass',
      'getAllClasses',
    ];
    for (const name of expected) {
      expect(rosters).toHaveProperty(name);
    }
  });

  it('roster data in the sibling file matches the current public data', async () => {
    const rosters = await import('./heroes-rosters');
    expect(rosters.HERO_INFO['rhinar, reckless rampage'])
      .toEqual(HERO_INFO['rhinar, reckless rampage']);
    expect(rosters.YOUNG_HERO_INFO['dorinthea'])
      .toEqual(YOUNG_HERO_INFO['dorinthea']);
  });
});

describe('heroes-meta.ts — owns integrations + competitive meta + showcase art', () => {
  // Note: `getHeroesByFormatDetailed` stays in heroes.ts — it depends on
  // toHeroDisplayName, which would create a cycle if pulled into meta.
  it('exports Talishar, LL, and Marvel constants + helpers', async () => {
    const meta = await import('./heroes-meta');
    const expected = [
      'TALISHAR_HERO_IDS',
      'TALISHAR_HERO_SLUGS',
      'getTalisharHeroSlug',
      'LIVING_LEGEND_POINTS',
      'LIVING_LEGEND_THRESHOLD',
      'LIVING_LEGEND_POINTS_UPDATED_AT',
      'LIVING_LEGEND_POINTS_SOURCE_LABEL',
      'getLivingLegendPoints',
      'isLivingLegendGraduated',
      'HERO_MARVEL_PRINTING_IDS',
    ];
    for (const name of expected) {
      expect(meta).toHaveProperty(name);
    }
  });

  it('meta data in the sibling file matches the current public data', async () => {
    const meta = await import('./heroes-meta');
    expect(meta.TALISHAR_HERO_IDS['rhinar, reckless rampage']).toBe('WTR001');
    expect(meta.LIVING_LEGEND_THRESHOLD).toBe(1000);
    expect(meta.HERO_MARVEL_PRINTING_IDS['arakni, huntsman']).toBeTruthy();
  });
});

// Young Chane was absent from YOUNG_HERO_INFO, so classifyHeroName('chane')
// fell through to HERO_NICKNAMES (chane → "Chane, Bound by Shadow") and
// classified the young hero as ADULT — create_deck then rejected him for
// Silver Age / Blitz even though the young card is legal in both.
describe('young Chane', () => {
  it('is in the young roster with the young card id (not the adult nickname target)', () => {
    const young = YOUNG_HERO_INFO['chane'];
    expect(young).toBeDefined();
    expect(young.cardUniqueId).toBe('mCCnJrJQkqJ7KfqKNHGnc');
    expect(young.cardUniqueId).not.toBe(HERO_INFO['chane, bound by shadow'].cardUniqueId);
    expect(young.classes).toEqual(['runeblade']);
    expect(young.talents).toEqual(['shadow']);
  });

  it('validates as a young hero in silver_age and blitz', () => {
    expect(validateHeroFormatLegality('chane', 'silver_age')).toEqual({ ok: true });
    expect(validateHeroFormatLegality('chane', 'blitz')).toEqual({ ok: true });
  });

  it('still rejects bare "chane" in cc and points to the adult name', () => {
    const result = validateHeroFormatLegality('chane', 'cc');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/chane, bound by shadow/i);
  });

  it('has a Talishar slug', () => {
    expect(TALISHAR_HERO_SLUGS['chane']).toBe('chane');
  });
});

describe('validateHeroFormatLegality — Future Classic Constructed', () => {
  it('requires an adult hero, like CC', () => {
    expect(validateHeroFormatLegality('kano, dracai of aether', 'future_cc')).toEqual({ ok: true });
    const young = validateHeroFormatLegality('kano', 'future_cc');
    expect(young.ok).toBe(false);
    // future_cc is the CC deck's search pool, so errors name the real format.
    if (!young.ok) expect(young.error).toContain('Classic Constructed');
    if (!young.ok) expect(young.error).not.toContain('Future');
  });
});

// IAR (Usurp the Shadow Throne) heroes were in the DB but not in the static
// rosters, so the deck matchup grid, /api/hero-printings and hero-format
// validation all had no idea Malice / Viserai, the Forsaken existed.
// card_unique_ids verified against prod via search_printings (sets:[iar], types:[hero]).
describe('IAR heroes — Malice & Viserai', () => {
  it('adult Malice, Domina of the Dead is a shadow necromancer in HERO_INFO', () => {
    const info = HERO_INFO['malice, domina of the dead'];
    expect(info).toBeDefined();
    expect(info.cardUniqueId).toBe('rBbRqEjWSWEdE1qSSfTau');
    expect(info.classes).toEqual(['necromancer']);
    expect(info.talents).toEqual(['shadow']);
  });

  it('young Malice is in YOUNG_HERO_INFO with the young card id', () => {
    const young = YOUNG_HERO_INFO['malice'];
    expect(young).toBeDefined();
    expect(young.cardUniqueId).toBe('p41fJeJE2jQZqPsom66wd');
    expect(young.cardUniqueId).not.toBe(HERO_INFO['malice, domina of the dead'].cardUniqueId);
    expect(young.classes).toEqual(['necromancer']);
    expect(young.talents).toEqual(['shadow']);
  });

  it('adult Viserai, the Forsaken is a shadow runeblade — distinct from Viserai, Rune Blood', () => {
    const info = HERO_INFO['viserai, the forsaken'];
    expect(info).toBeDefined();
    expect(info.cardUniqueId).toBe('gdmOiOhZTn2i5G2Bh3YVt');
    expect(info.cardUniqueId).not.toBe(HERO_INFO['viserai, rune blood'].cardUniqueId);
    expect(info.classes).toEqual(['runeblade']);
    expect(info.talents).toEqual(['shadow']);
  });

  it('young Viserai, Between Worlds is in YOUNG_HERO_INFO — distinct from young Viserai', () => {
    const young = YOUNG_HERO_INFO['viserai, between worlds'];
    expect(young).toBeDefined();
    expect(young.cardUniqueId).toBe('IWzODTxtdwDV588ZRhqbE');
    expect(young.cardUniqueId).not.toBe(YOUNG_HERO_INFO['viserai'].cardUniqueId);
    expect(young.classes).toEqual(['runeblade']);
    expect(young.talents).toEqual(['shadow']);
  });

  it('"viserai" nickname still means Viserai, Rune Blood', () => {
    expect(HERO_NICKNAMES['viserai']).toBe('Viserai, Rune Blood');
  });

  it('"malice" nickname resolves to the adult hero (levia pattern)', () => {
    expect(HERO_NICKNAMES['malice' as keyof typeof HERO_NICKNAMES]).toBe('Malice, Domina of the Dead');
  });

  it('has Talishar slugs matching LegalHeroesHelper.php', () => {
    expect(TALISHAR_HERO_SLUGS['malice, domina of the dead']).toBe('malice_domina_of_the_dead');
    expect(TALISHAR_HERO_SLUGS['malice']).toBe('malice');
    expect(TALISHAR_HERO_SLUGS['viserai, the forsaken']).toBe('viserai_the_forsaken');
    expect(TALISHAR_HERO_SLUGS['viserai, between worlds']).toBe('viserai_between_worlds');
  });

  it('has Talishar collector ids (IAR)', () => {
    expect(TALISHAR_HERO_IDS['malice, domina of the dead']).toBe('IAR053');
    expect(TALISHAR_HERO_IDS['malice']).toBe('IAR054');
    expect(TALISHAR_HERO_IDS['viserai, the forsaken']).toBe('IAR106');
    expect(TALISHAR_HERO_IDS['viserai, between worlds']).toBe('IAR107');
  });

  it('adult forms are legal in cc / future_cc, young forms in silver_age / blitz', () => {
    expect(validateHeroFormatLegality('malice, domina of the dead', 'future_cc')).toEqual({ ok: true });
    expect(validateHeroFormatLegality('viserai, the forsaken', 'cc')).toEqual({ ok: true });
    expect(validateHeroFormatLegality('malice', 'silver_age')).toEqual({ ok: true });
    expect(validateHeroFormatLegality('viserai, between worlds', 'blitz')).toEqual({ ok: true });
    expect(validateHeroFormatLegality('malice', 'future_cc').ok).toBe(false);
    expect(validateHeroFormatLegality('viserai, between worlds', 'cc').ok).toBe(false);
  });
});

// Baalghor (IAR159) is a young-only shadow demon hero with no class of his own
// (DB: classes {generic}, talents {shadow}). He had Talishar entries in
// heroes-meta.ts but no roster entry, so Silver Age / Blitz matchup grids and
// hero-format validation didn't know him.
describe('IAR heroes — Baalghor, Omen of the End', () => {
  it('is in YOUNG_HERO_INFO as a generic-class shadow hero', () => {
    const info = YOUNG_HERO_INFO['baalghor, omen of the end'];
    expect(info).toBeDefined();
    expect(info.cardUniqueId).toBe('FmWWpM8FLJCCzQLKBwwKk');
    expect(info.classes).toEqual(['generic']);
    expect(info.talents).toEqual(['shadow']);
    expect(HERO_INFO['baalghor, omen of the end']).toBeUndefined();
  });

  it('is legal in silver_age and blitz, not in cc / future_cc', () => {
    expect(validateHeroFormatLegality('baalghor, omen of the end', 'silver_age')).toEqual({ ok: true });
    expect(validateHeroFormatLegality('baalghor, omen of the end', 'blitz')).toEqual({ ok: true });
    expect(validateHeroFormatLegality('baalghor, omen of the end', 'cc').ok).toBe(false);
    expect(validateHeroFormatLegality('baalghor, omen of the end', 'future_cc').ok).toBe(false);
  });

  it('resolves via the "baalghor" shortName', () => {
    expect(getHeroInfo('baalghor')?.cardUniqueId).toBe('FmWWpM8FLJCCzQLKBwwKk');
  });
});

// Outbreak (OBK, spoilers 2026-10) + Mastery Pack Assassin (MPA) heroes.
// card_unique_ids verified against PROD (/api/printings/search sets:[obk,mpa]
// types:[hero]); Talishar slugs from LegalHeroesHelper.php. Transform backs
// (Min, Mad / Min, Half-Mad) are not starting heroes, so not in the rosters.
describe('OBK + MPA heroes', () => {
  const ADULT = [
    { key: 'azalea, ace of spades', id: 'ajIaY-voPFM1coEtLaYkR', classes: ['assassin', 'ranger'], talents: [], slug: 'azalea_ace_of_spades', cn: 'OBK080' },
    { key: 'huxley, racketeer', id: 'sPx9P2IeAz10Z8-mjAWy-', classes: ['assassin', 'mechanologist'], talents: [], slug: 'huxley_racketeer', cn: 'OBK071' },
    { key: 'min, genius', id: 'qMjpSIWpxH-YcuJC_hKVB', classes: ['mechanologist'], talents: ['chaos'], slug: 'min_genius', cn: 'OBK006' },
    { key: 'vyle, catalyst of collapse', id: 'ieGJJif0fHd1P1wbH5Qw1', classes: ['ranger'], talents: ['chaos'], slug: 'vyle_catalyst_of_collapse', cn: 'OBK012' },
    { key: 'dr. mortimer, blight of the pits', id: '4n3hvvfPw3xlRSVx79qBu', classes: ['assassin'], talents: [], slug: 'dr_mortimer_blight_of_the_pits', cn: 'MPA002' },
  ];
  const YOUNG = [
    { key: 'azalea, lone vigilante', id: 'FTh0O7kOL38wfEMZmb7Eo', classes: ['assassin', 'ranger'], talents: [], slug: 'azalea_lone_vigilante', cn: 'OBK081' },
    { key: 'huxley', id: 'ynpGP30LezkBOwrMcTfns', classes: ['assassin', 'mechanologist'], talents: [], slug: 'huxley', cn: 'OBK072' },
    { key: 'min, half-genius', id: '2Alh9TLvPamJ6KvGaJsVk', classes: ['mechanologist'], talents: ['chaos'], slug: 'min_half_genius', cn: 'OBK007' },
    { key: 'vyle', id: 'lpH_vU_cnOvmcqWtS-vAA', classes: ['ranger'], talents: ['chaos'], slug: 'vyle', cn: 'OBK013' },
    { key: 'dr. mortimer', id: 'TZ-TzLWYg_W0pmQnL1wz1', classes: ['assassin'], talents: [], slug: 'dr_mortimer', cn: 'MPA003' },
    { key: 'mortimer, living virus', id: '7KEzp9kenB86cmEQxy-G5', classes: ['assassin'], talents: ['chaos'], slug: 'mortimer_living_virus', cn: 'OBK001' },
    { key: 'α-01, first cogwarden', id: '7F3pF9h2wliPbhUVa2q6S', classes: ['mechanologist', 'ranger'], talents: [], slug: 'alpha_01_first_cogwarden', cn: 'OBK089' },
  ];

  it.each(ADULT)('adult $key: roster, Talishar ids, CC-legal', (h) => {
    expect(HERO_INFO[h.key]).toMatchObject({ cardUniqueId: h.id, classes: h.classes, talents: h.talents });
    expect(YOUNG_HERO_INFO[h.key]).toBeUndefined();
    expect(TALISHAR_HERO_SLUGS[h.key]).toBe(h.slug);
    expect(TALISHAR_HERO_IDS[h.key]).toBe(h.cn);
    expect(validateHeroFormatLegality(h.key, 'cc')).toEqual({ ok: true });
    expect(validateHeroFormatLegality(h.key, 'silver_age').ok).toBe(false);
  });

  it.each(YOUNG)('young $key: roster, Talishar ids, Silver Age / Blitz', (h) => {
    expect(YOUNG_HERO_INFO[h.key]).toMatchObject({ cardUniqueId: h.id, classes: h.classes, talents: h.talents });
    expect(HERO_INFO[h.key]).toBeUndefined();
    expect(TALISHAR_HERO_SLUGS[h.key]).toBe(h.slug);
    expect(TALISHAR_HERO_IDS[h.key]).toBe(h.cn);
    expect(validateHeroFormatLegality(h.key, 'silver_age')).toEqual({ ok: true });
    expect(validateHeroFormatLegality(h.key, 'blitz')).toEqual({ ok: true });
    expect(validateHeroFormatLegality(h.key, 'cc').ok).toBe(false);
  });

  it('nicknames resolve to the adult heroes; "azalea" still means Ace in the Hole', () => {
    const nick = (n: string) => HERO_NICKNAMES[n as keyof typeof HERO_NICKNAMES];
    expect(nick('huxley')).toBe('Huxley, Racketeer');
    expect(nick('vyle')).toBe('Vyle, Catalyst of Collapse');
    expect(nick('min')).toBe('Min, Genius');
    expect(nick('mortimer')).toBe('Dr. Mortimer, Blight of the Pits');
    expect(nick('azalea')).toBe('Azalea, Ace in the Hole');
  });

  it('young heroes render under their own names, not the adult nickname', () => {
    for (const h of YOUNG) {
      const info = YOUNG_HERO_INFO[h.key];
      expect(toHeroDisplayName(h.key, info?.shortName).toLowerCase()).toBe(h.key);
    }
    expect(toHeroDisplayName('α-01, first cogwarden', YOUNG_HERO_INFO['α-01, first cogwarden']?.shortName)).toBe('α-01, First Cogwarden');
    expect(toHeroDisplayName('dr. mortimer, blight of the pits', HERO_INFO['dr. mortimer, blight of the pits']?.shortName)).toBe('Dr. Mortimer, Blight of the Pits');
  });
});

// Young heroes that were in the DB (and most in TALISHAR_HERO_IDS) but missing
// from YOUNG_HERO_INFO, so heroLegal fell back to loose OR matching for them.
// card_unique_ids verified against PROD (search_printings name + isHero);
// slugs and ids from Talishar's LegalHeroesHelper.php / GeneratedSetID.php.
// Emperor and Killjoy are multi-class AND talented.
describe('young heroes added 2026-11', () => {
  const YOUNG = [
    { key: 'blaze, firemind', id: 'hJdWJJWrBzNBBFz9BCJDw', classes: ['wizard'], talents: [], slug: 'blaze_firemind', cn: 'HER117', short: 'blaze', display: 'Blaze, Firemind' },
    { key: 'brevant, civic protector', id: 'jBtHRMcRntDhhGzKtzKFB', classes: ['guardian'], talents: [], slug: 'brevant_civic_protector', cn: 'TCC027', short: 'brevant', display: 'Brevant, Civic Protector' },
    { key: 'dorinthea, quicksilver prodigy', id: 'NJJCGNjdCFzrjLqGfL6mR', classes: ['warrior'], talents: [], slug: 'dorinthea_quicksilver_prodigy', cn: 'DVR001', short: 'dori-qp', display: 'Dorinthea, Quicksilver Prodigy' },
    { key: 'emperor, dracai of aesir', id: 'QgqNQGbtcF6NNBMDbDMhh', classes: ['warrior', 'wizard'], talents: ['royal', 'draconic'], slug: 'emperor_dracai_of_aesir', cn: 'DYN001', short: 'emperor', display: 'Emperor, Dracai of Aesir' },
    { key: 'enigma, new moon', id: '9HfDfRR8m8cLKDdg88gjm', classes: ['illusionist'], talents: ['mystic'], slug: 'enigma_new_moon', cn: 'MST238', short: 'enigma-nm', display: 'Enigma, New Moon' },
    { key: 'genis wotchuneed', id: 'Mqj9K8NgJ7LFBwMKWk6L7', classes: ['merchant'], talents: [], slug: 'genis_wotchuneed', cn: 'EVR085', short: 'genis', display: 'Genis Wotchuneed' },
    { key: 'hala', id: 'PCcMjhHfKKrmH8hR9LQBc', classes: ['warrior'], talents: [], slug: 'hala', cn: 'MPW004', short: 'hala-y', display: 'Hala' },
    { key: 'killjoy, the crooked blade', id: '9ngQ9QRpcTPQtpcnjwrRw', classes: ['warrior', 'thief'], talents: ['reviled'], slug: 'killjoy_the_crooked_blade', cn: 'SPW001', short: 'killjoy', display: 'Killjoy, the Crooked Blade' },
    { key: 'melody, sing-along', id: 'npDPz98H6BnJGDzHBmdGk', classes: ['bard'], talents: [], slug: 'melody_sing_along', cn: 'TCC049', short: 'melody', display: 'Melody, Sing-along' },
    { key: 'prism, advent of thrones', id: 'dhbhdcr8CB6ngRrf9GTgm', classes: ['illusionist'], talents: ['light'], slug: 'prism_advent_of_thrones', cn: 'DTD002', short: 'prism-aot', display: 'Prism, Advent of Thrones' },
    { key: 'professor teklovossen', id: 'BLCMLHnwnbRKbdhPJ9DQp', classes: ['mechanologist'], talents: [], slug: 'professor_teklovossen', cn: 'TCC001', short: 'prof-teklo', display: 'Professor Teklovossen' },
    { key: 'shiyana, diamond gemini', id: 'n9r77QwMzdWJmnfhPLN9J', classes: ['shapeshifter'], talents: [], slug: 'shiyana_diamond_gemini', cn: 'CRU097', short: 'shiyana', display: 'Shiyana, Diamond Gemini' },
    { key: 'yoji, royal protector', id: 'ncc6tmdrfHgnz9DhPqnwC', classes: ['guardian'], talents: [], slug: 'yoji_royal_protector', cn: 'DYN025', short: 'yoji', display: 'Yoji, Royal Protector' },
    { key: 'zane, broadly beloved', id: 'tjQzWM7HtWqpk8R8T8TNW', classes: ['warrior'], talents: ['revered'], slug: 'zane_broadly_beloved', cn: 'SPW003', short: 'zane', display: 'Zane, Broadly Beloved' },
  ];

  it.each(YOUNG)('young $key: roster, Talishar ids, young formats only', (h) => {
    expect(YOUNG_HERO_INFO[h.key]).toMatchObject({ cardUniqueId: h.id, classes: h.classes, talents: h.talents, shortName: h.short });
    expect(HERO_INFO[h.key]).toBeUndefined();
    expect(TALISHAR_HERO_SLUGS[h.key]).toBe(h.slug);
    expect(TALISHAR_HERO_IDS[h.key]).toBe(h.cn);
    expect(validateHeroFormatLegality(h.key, 'blitz')).toEqual({ ok: true });
    expect(validateHeroFormatLegality(h.key, 'cc').ok).toBe(false);
  });

  it.each(YOUNG)('young $key: resolves by shortName and renders its own name', (h) => {
    expect(getHeroInfo(h.short)?.cardUniqueId).toBe(h.id);
    expect(toHeroDisplayName(h.key, YOUNG_HERO_INFO[h.key]?.shortName)).toBe(h.display);
  });

  it('adult nicknames keep meaning the adult heroes', () => {
    const nick = (n: string) => HERO_NICKNAMES[n as keyof typeof HERO_NICKNAMES];
    expect(nick('dori')).toBe('Dorinthea Ironsong');
    expect(nick('hala')).toBe('Hala, Bladesaint of the Vow');
    expect(nick('enigma')).toBe('Enigma, Ledger of Ancestry');
    expect(nick('teklo')).toBe('Teklovossen, Esteemed Magnate');
  });
});

describe('young Zyggy', () => {
  it('has the same Lightning essence as the adult (both print "Lightning Illusionist")', () => {
    expect(YOUNG_HERO_INFO['zyggy'].essences).toEqual(['lightning']);
  });
});
