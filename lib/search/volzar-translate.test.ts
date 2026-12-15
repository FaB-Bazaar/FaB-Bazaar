/**
 * Volzar scope on /opt: plain English → structured /opt state. The LLM is
 * asked for a JSON PrintingsSearchFilters object; everything here is the pure
 * half — extracting that JSON, sanitising it against the real vocabulary so a
 * hallucinated class/keyword can never reach the search, and mapping it onto
 * OptUiState (chips + query + scope) via the existing filters→/opt mapper.
 */
import { describe, it, expect } from 'vitest';
import { parseTranslation, translationToOptState, buildTranslateSystemPrompt } from './volzar-translate';
import { DEFAULT_OPT_STATE, paramsToUiState, uiStateToParams } from './opt-url-state';
import { optStateToFilters } from './opt-search-request';

describe('parseTranslation', () => {
  it('extracts a JSON object from a plain reply', () => {
    expect(parseTranslation('{"classes":["ninja"],"color":"blue","keywords":["go again"]}'))
      .toEqual({ classes: ['ninja'], color: 'blue', keywords: ['go again'] });
  });

  it('tolerates a ```json fence and surrounding prose', () => {
    const raw = 'Sure — here you go:\n```json\n{"classes":["ninja"],"pitch":3}\n```\nAnything else?';
    expect(parseTranslation(raw)).toEqual({ classes: ['ninja'], pitch: 3 });
  });

  it('drops unknown keys and hallucinated values, keeps the valid ones', () => {
    const out = parseTranslation(JSON.stringify({
      classes: ['ninja', 'paladin'],            // paladin is not a FaB class
      keywords: ['go again', 'haste'],          // haste is not a FaB keyword
      types: ['attack', 'sorcery'],
      rarities: ['m', 'x'],
      pitch: 7,                                 // out of range → dropped
      priceMax: 5,
      heroLegal: 'Dorinthea',                   // no chip — carried into the query as hero:
      sql: 'DROP TABLE cards',                  // unknown key
    }));
    expect(out).toEqual({
      classes: ['ninja'], keywords: ['go again'], types: ['attack'], rarities: ['m'],
      priceMax: 5, heroLegal: 'Dorinthea',
    });
  });

  it('lower-cases class / keyword / type values and accepts colour names for pitch', () => {
    expect(parseTranslation('{"classes":["Ninja"],"keywords":["Go Again"],"types":["Attack"],"color":"Blue"}'))
      .toEqual({ classes: ['ninja'], keywords: ['go again'], types: ['attack'], color: 'blue' });
  });

  it('returns null when there is no JSON object at all', () => {
    expect(parseTranslation('I could not understand that.')).toBeNull();
  });
});

describe('translationToOptState', () => {
  it('blue ninja go again → pitch chip + class chip + keyword chip, empty name query, Name scope', () => {
    const s = translationToOptState({ classes: ['ninja'], color: 'blue', keywords: ['go again'] });
    expect(s.selectedPitch).toEqual([3]);
    expect(s.selectedClasses).toEqual(['ninja']);
    expect(s.selectedKeywords).toEqual(['go again']);
    expect(s.query).toBe('');
    expect(s.searchMode).toBe('name');
  });

  it('a rules-text search lands in Text scope with the phrase as the query', () => {
    const s = translationToOptState({ text: 'deal arcane damage', classes: ['wizard'] });
    expect(s.query).toBe('deal arcane damage');
    expect(s.searchMode).toBe('text');
    expect(s.selectedClasses).toEqual(['wizard']);
  });

  it('a card-name search keeps the name as the query in Name scope', () => {
    const s = translationToOptState({ name: 'command and conquer', foilings: ['r'] });
    expect(s.query).toBe('command and conquer');
    expect(s.searchMode).toBe('name');
    expect(s.selectedFoilings).toEqual(['r']);
  });

  it('a hero request becomes a hero: shorthand token in the query (there is no hero chip)', () => {
    const s = translationToOptState({ heroLegal: 'Dorinthea', rarities: ['m'] });
    expect(s.query).toBe('hero:dorinthea');
    expect(s.selectedRarities).toEqual(['m']);
  });

  it('always resets every filter field it does not set (a new question replaces the old chips)', () => {
    const s = translationToOptState({ classes: ['ninja'] });
    expect(s.selectedKeywords).toEqual([]);
    expect(s.selectedSets).toEqual([]);
    expect(s.priceMax).toBe('');
  });
});

describe('buildTranslateSystemPrompt', () => {
  it('lists the real vocabulary so the model has nothing to guess', () => {
    const p = buildTranslateSystemPrompt();
    expect(p).toContain('ninja');
    expect(p).toContain('go again');
    expect(p).toContain('defense reaction');
    expect(p).not.toContain('future_cc'); // retired — only the real formats
    expect(p).toMatch(/JSON/);
  });
});

describe('rules-text phrasing + facet tags', () => {
  const TAGS = [
    { id: 'on-hit-payoff', label: 'On-hit payoff', def: '' },
    { id: 'combo-enabler', label: 'Combo enabler', def: 'Sets up combo attacks' },
  ];

  it('the prompt teaches FaB templating so "on hit" becomes "when this hits", not the user\'s paraphrase', () => {
    const p = buildTranslateSystemPrompt({ facetTags: TAGS });
    expect(p).toContain('when this hits');
    expect(p).toContain('when this defends');
    expect(p).toContain('arcane damage');
    expect(p).toMatch(/on hit/i);
  });

  it('the prompt lists the live facet tags with labels', () => {
    const p = buildTranslateSystemPrompt({ facetTags: TAGS });
    expect(p).toContain('on-hit-payoff');
    expect(p).toContain('Combo enabler');
  });

  it('parseTranslation keeps facetTags that exist and drops the rest', () => {
    const out = parseTranslation('{"facetTags":["combo-enabler","made-up-tag"],"classes":["ninja"]}', { facetTagIds: new Set(['combo-enabler']) });
    expect(out).toEqual({ facetTags: ['combo-enabler'], classes: ['ninja'] });
  });

  it('parseTranslation drops facetTags entirely when no live list is supplied', () => {
    expect(parseTranslation('{"facetTags":["combo-enabler"]}')).toEqual({});
  });

  it('facet tags map onto the /opt tags chips', () => {
    const s = translationToOptState({ facetTags: ['combo-enabler'], classes: ['ninja'] });
    expect(s.selectedFacets).toEqual(['combo-enabler']);
    expect(s.selectedClasses).toEqual(['ninja']);
  });
});

describe('excluded types ("non-attack actions")', () => {
  // Attack action cards carry BOTH 'action' and 'attack' in cards.types, so the
  // Action chip alone returns them too — the exclusion has to survive the trip.
  const serverFilters = (filters: Record<string, unknown>) => {
    const state = { ...DEFAULT_OPT_STATE, ...translationToOptState(filters) };
    return optStateToFilters(state, state.query);
  };

  it('parseTranslation keeps a real excluded type and drops invented ones', () => {
    expect(parseTranslation('{"types":["action"],"typesNot":["Attack","sorcery"]}'))
      .toEqual({ types: ['action'], typesNot: ['attack'] });
  });

  it('non-attack actions that care about 6 power → action, not attack, rules text', () => {
    expect(serverFilters({ types: ['action'], typesNot: ['attack'], text: '6 or more' }))
      .toMatchObject({ types: ['action'], typesNot: ['attack'], text: '6 or more' });
  });

  it('combines with a hero and a card name without leaking into either', () => {
    const f = serverFilters({ typesNot: ['attack'], heroLegal: 'Levia', name: 'bellow' });
    expect(f).toMatchObject({ typesNot: ['attack'], name: 'bellow' });
    expect(f.heroLegal).toBe('Levia, Shadowborn Abomination');
  });

  it('drops excluded types the t: token cannot carry (two-word types)', () => {
    expect(parseTranslation('{"typesNot":["attack reaction"]}')).toEqual({});
  });
});

describe('prompt guidance for 6-power and block asks', () => {
  const p = buildTranslateSystemPrompt();

  it('teaches the non-attack action shape and the 6-power template', () => {
    expect(p).toContain('"types":["action"],"typesNot":["attack"]');
    expect(p).toContain('text: "6 or more"');
  });

  it('reads "block 3" as a defense value, not the Block card type', () => {
    expect(p).toContain('"blue block 3 that levia can play" → {"color":"blue","defenseMin":3,"heroLegal":"Levia"}');
    // The verb form flipped to the Block type on the live model until it had its own example.
    expect(p).toContain('"red cards that block for 3" → {"color":"red","defenseMin":3}');
  });
});

describe('two types at once ("instant auras")', () => {
  const toFilters = (filters: Record<string, unknown>) => {
    const state = { ...DEFAULT_OPT_STATE, ...translationToOptState(filters) };
    return optStateToFilters(state, state.query);
  };

  it('requires both types: the second goes to the filter that ANDs with type', () => {
    expect(toFilters({ types: ['instant', 'aura'] })).toMatchObject({ types: ['instant'], subtypes: ['aura'] });
  });

  it('uses the chip slug for the first type, so its chip lights up', () => {
    expect(translationToOptState({ types: ['attack reaction', 'trap'] }).selectedType).toBe('attack-reaction');
  });

  it('leaves the slot filter empty for a single type', () => {
    expect(translationToOptState({ types: ['aura'] }).selectedSlots).toEqual([]);
  });

  it('survives a shared /opt link', () => {
    const state = { ...DEFAULT_OPT_STATE, ...translationToOptState({ types: ['instant', 'aura'] }) };
    expect(paramsToUiState(uiStateToParams(state))).toMatchObject({ selectedType: 'instant', selectedSlots: ['aura'] });
  });
});

describe('heroes that share a first name', () => {
  const hero = (heroLegal: string) => translationToOptState({ heroLegal }).query;

  it('keeps the title: Viserai, the Forsaken is Shadow, plain Viserai is not', () => {
    expect(hero('Viserai, the Forsaken')).toBe('hero:forsaken');
    expect(hero('viserai the forsaken')).toBe('hero:forsaken');
    expect(hero('Viserai')).toBe('hero:viserai');
  });

  it('falls back to the first name for an unknown title', () => {
    expect(hero('Levia, Queen of Nothing')).toBe('hero:levia');
  });
});

describe('printed wording for the asks that returned nothing', () => {
  it.each([
    ["can't gain {h}"], ['gain _{h}'], ['with stealth'],
    ['banish a card from their hand'], ['from your banished zone'], ['create a spectral shield'],
  ])('the prompt teaches %s', (text) => {
    expect(buildTranslateSystemPrompt()).toContain(`text: "${text}"`);
  });

  it('shows the two-type shape', () => {
    expect(buildTranslateSystemPrompt()).toContain('"types":["instant","aura"]');
  });
});

describe('"block 3" is a defense value even when the model says Block type', () => {
  const reply = '{"types":["block"],"color":"blue","defenseMin":3}';
  const parse = (question: string, raw = reply) => parseTranslation(raw, { question });

  it.each(['blue block 3 that levia can play', 'blue cards that block for 3', 'non attack blue cards that blocks 3', 'blue 3 block'])(
    'drops the Block type for "%s"', (q) => {
      expect(parse(q)).toEqual({ color: 'blue', defenseMin: 3 });
    });

  it.each(['blue block cards that block for 3', 'good blue block cards', 'card type block, blocks for 3'])(
    'keeps the Block type for "%s"', (q) => {
      expect(parse(q)).toEqual({ types: ['block'], color: 'blue', defenseMin: 3 });
    });

  it('keeps the type when the model gave no defense value to fall back on', () => {
    expect(parse('blue block 3', '{"types":["block"]}')).toEqual({ types: ['block'] });
  });
});

describe('finishes that players call foilings', () => {
  it('accepts EA and Marvel, and tells the model EA means extended art', () => {
    expect(parseTranslation('{"foilings":["EA","marvel","shiny"]}')).toEqual({ foilings: ['ea', 'marvel'] });
    expect(buildTranslateSystemPrompt()).toContain('ea=EA (extended art)');
  });
});
