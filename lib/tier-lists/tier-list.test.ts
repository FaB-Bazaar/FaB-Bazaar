/**
 * Tier lists: a named ranking of heroes ("Road to Nationals 2027 A") that the
 * My Results page compares a player's own record against. Pure rules — hero
 * name matching, input cleaning and the comparison itself.
 */
import { describe, it, expect } from 'vitest';
import { cleanTierList, compareWithTierList, moveHero, nudgeHero, resolveTierListHero, TIER_COLORS } from './tier-list';

describe('resolveTierListHero', () => {
  it('takes a Talishar hero id as it is', () => {
    expect(resolveTierListHero('ser_boltyn_breaker_of_dawn', 'cc')).toEqual({ id: 'ser_boltyn_breaker_of_dawn' });
  });

  it('takes a full card name, whatever the casing', () => {
    expect(resolveTierListHero("Maxx 'The Hype' Nitro", 'cc')).toEqual({ id: 'maxx_the_hype_nitro' });
    expect(resolveTierListHero('jarl vetreiði', 'cc')).toEqual({ id: 'jarl_vetreidi' });
  });

  it('takes a first name when only one hero of the format has it', () => {
    expect(resolveTierListHero('Kano', 'cc')).toEqual({ id: 'kano_dracai_of_aether' });
    expect(resolveTierListHero('Boltyn', 'cc')).toEqual({ id: 'ser_boltyn_breaker_of_dawn' });
  });

  it('takes the name without the title, honorific or not', () => {
    expect(resolveTierListHero('Ser Boltyn', 'cc')).toEqual({ id: 'ser_boltyn_breaker_of_dawn' });
    expect(resolveTierListHero('Gravy Bones', 'cc')).toEqual({ id: 'gravy_bones_shipwrecked_looter' });
    expect(resolveTierListHero('Dr. Mortimer', 'cc')).toEqual({ id: 'dr_mortimer_blight_of_the_pits' });
  });

  it('picks the young hero for a young-hero format', () => {
    expect(resolveTierListHero('Kano', 'blitz')).toEqual({ id: 'kano' });
    expect(resolveTierListHero('Kano', 'silver_age')).toEqual({ id: 'kano' });
  });

  it('takes a nickname', () => {
    expect(resolveTierListHero('Starvo', 'cc')).toEqual({ id: 'bravo_star_of_the_show' });
  });

  it('asks which one when a first name fits several heroes', () => {
    const result = resolveTierListHero('Arakni', 'cc');
    expect(result).toMatchObject({ error: 'ambiguous' });
    expect((result as { candidates: string[] }).candidates).toEqual(
      expect.arrayContaining(['arakni_huntsman', 'arakni_marionette']),
    );
  });

  it('says so when it knows no such hero', () => {
    expect(resolveTierListHero('Gandalf', 'cc')).toEqual({ error: 'unknown' });
    expect(resolveTierListHero('', 'cc')).toEqual({ error: 'unknown' });
  });
});

describe('cleanTierList', () => {
  const input = {
    name: '  Road to Nationals 2027 A ',
    tiers: [
      { label: 'Going To Win A Lot', heroes: ['Kano', 'ser_boltyn_breaker_of_dawn'] },
      { label: 'Not Going To Win Any', color: 'purple', heroes: ['Rhinar'] },
    ],
  };

  it('trims the name, defaults to Classic Constructed and turns names into hero ids', () => {
    const result = cleanTierList(input);
    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Road to Nationals 2027 A',
        format: 'cc',
        tiers: [
          { label: 'Going To Win A Lot', color: TIER_COLORS[0], heroes: ['kano_dracai_of_aether', 'ser_boltyn_breaker_of_dawn'] },
          { label: 'Not Going To Win Any', color: 'purple', heroes: ['rhinar_reckless_rampage'] },
        ],
      },
    });
  });

  it('needs a name', () => {
    expect(cleanTierList({ ...input, name: ' ' })).toMatchObject({ ok: false });
  });

  it('refuses a format it does not know', () => {
    expect(cleanTierList({ ...input, format: 'draft' })).toMatchObject({ ok: false });
  });

  it('lists every hero it could not place, by tier', () => {
    const result = cleanTierList({
      name: 'x',
      tiers: [{ label: 'Top', heroes: ['Kano', 'Gandalf', 'Arakni'] }],
    });
    expect(result.ok).toBe(false);
    const problems = (result as { problems: string[] }).problems;
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('Gandalf');
    expect(problems[1]).toContain('Arakni');
    expect(problems[1]).toContain('arakni_marionette');
  });

  it('refuses a hero placed twice', () => {
    const result = cleanTierList({
      name: 'x',
      tiers: [{ label: 'Top', heroes: ['Kano'] }, { label: 'Low', heroes: ['kano_dracai_of_aether'] }],
    });
    expect(result).toMatchObject({ ok: false });
    expect((result as { problems: string[] }).problems[0]).toContain('Kano');
  });

  it('keeps an empty tier, and a list with no tiers', () => {
    expect(cleanTierList({ name: 'x', tiers: [{ label: 'Top', heroes: [] }] })).toMatchObject({
      ok: true, value: { tiers: [{ label: 'Top', heroes: [] }] },
    });
    expect(cleanTierList({ name: 'x' })).toMatchObject({ ok: true, value: { tiers: [] } });
  });

  it('needs a label on every tier and refuses an unknown colour', () => {
    expect(cleanTierList({ name: 'x', tiers: [{ label: '', heroes: [] }] })).toMatchObject({ ok: false });
    expect(cleanTierList({ name: 'x', tiers: [{ label: 'Top', color: 'pink', heroes: [] }] })).toMatchObject({ ok: false });
  });
});

describe('compareWithTierList', () => {
  const tiers = [
    { label: 'Top', color: 'red' as const, heroes: ['a', 'b'] },
    { label: 'Mid', color: 'yellow' as const, heroes: ['c'] },
    { label: 'Empty', color: 'green' as const, heroes: [] },
  ];
  const cells = {
    a: { games: 4, wins: 3 },
    c: { games: 2, wins: 0 },
    z: { games: 5, wins: 5 },
  };

  it('puts my record on every hero of every tier, in the list\'s order', () => {
    const result = compareWithTierList(cells, tiers);
    expect(result.tiers.map((t) => t.label)).toEqual(['Top', 'Mid', 'Empty']);
    expect(result.tiers[0].heroes).toEqual([
      { hero: 'a', games: 4, wins: 3, pct: 75 },
      { hero: 'b', games: 0, wins: 0, pct: null },
    ]);
  });

  it('adds up my record against each tier', () => {
    const result = compareWithTierList(cells, tiers);
    expect(result.tiers.map((t) => t.total)).toEqual([
      { games: 4, wins: 3 },
      { games: 2, wins: 0 },
      { games: 0, wins: 0 },
    ]);
  });

  it('keeps the heroes I played that the list leaves out, most played first', () => {
    const result = compareWithTierList({ ...cells, y: { games: 9, wins: 1 } }, tiers);
    expect(result.unlisted).toEqual([
      { hero: 'y', games: 9, wins: 1, pct: 11 },
      { hero: 'z', games: 5, wins: 5, pct: 100 },
    ]);
  });
});

describe('moveHero', () => {
  const tiers = [
    { label: 'Top', color: 'red' as const, heroes: ['a', 'b'] },
    { label: 'Mid', color: 'yellow' as const, heroes: ['c'] },
  ];

  it('puts an unranked hero at the end of a tier', () => {
    expect(moveHero(tiers, 'x', 1).map((t) => t.heroes)).toEqual([['a', 'b'], ['c', 'x']]);
  });

  it('moves a hero from one tier to another, before a given hero', () => {
    expect(moveHero(tiers, 'c', 0, 'b').map((t) => t.heroes)).toEqual([['a', 'c', 'b'], []]);
  });

  it('re-orders inside a tier', () => {
    expect(moveHero(tiers, 'b', 0, 'a').map((t) => t.heroes)).toEqual([['b', 'a'], ['c']]);
  });

  it('takes a hero off the list', () => {
    expect(moveHero(tiers, 'a', null).map((t) => t.heroes)).toEqual([['b'], ['c']]);
  });

  it('dropping a hero on itself changes nothing', () => {
    expect(moveHero(tiers, 'a', 0, 'a').map((t) => t.heroes)).toEqual([['a', 'b'], ['c']]);
  });

  it('never changes the list it was given', () => {
    moveHero(tiers, 'c', 0);
    expect(tiers[1].heroes).toEqual(['c']);
  });
});

describe('nudgeHero', () => {
  const tiers = [{ label: 'Top', color: 'red' as const, heroes: ['a', 'b', 'c'] }];
  it('moves a hero one place left or right inside its tier, stopping at the ends', () => {
    expect(nudgeHero(tiers, 'b', -1)[0].heroes).toEqual(['b', 'a', 'c']);
    expect(nudgeHero(tiers, 'b', 1)[0].heroes).toEqual(['a', 'c', 'b']);
    expect(nudgeHero(tiers, 'a', -1)[0].heroes).toEqual(['a', 'b', 'c']);
    expect(nudgeHero(tiers, 'c', 1)[0].heroes).toEqual(['a', 'b', 'c']);
  });
});
