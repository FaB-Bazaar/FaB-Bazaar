import { describe, it, expect } from 'vitest';
import { GROUP_NAME_MAX, normalizeGroupQuery, validateGroupText } from './group-rules';

describe('normalizeGroupQuery (the /tags filters a card group is made of)', () => {
  it('keeps the filters and drops how the page was being viewed', () => {
    expect(normalizeGroupQuery('?keywords=boost&type=attack&costMax=1&powerMin=4&sortBy=name&sortOrder=desc&view=checklist&cols=6&group=0'))
      .toBe('costMax=1&keywords=boost&powerMin=4&type=attack');
  });

  it('gives the same text for the same filters in another order', () => {
    expect(normalizeGroupQuery('powerMin=4&keywords=boost')).toBe(normalizeGroupQuery('keywords=boost&powerMin=4'));
  });

  it('drops filters that depend on who is looking', () => {
    expect(normalizeGroupQuery('keywords=boost&owned=1')).toBe('keywords=boost');
  });

  it('keeps the search box text and tags', () => {
    expect(normalizeGroupQuery('q=t%3Aattack&tags=on-hit-payoff&tagsAll=1')).toBe('q=t%3Aattack&tags=on-hit-payoff&tagsAll=1');
  });

  it('is empty when nothing but view settings was given', () => {
    expect(normalizeGroupQuery('sortBy=name&view=images')).toBe('');
    expect(normalizeGroupQuery('')).toBe('');
  });

  it('ignores parameters the page does not know', () => {
    expect(normalizeGroupQuery('keywords=boost&utm_source=x&redirect=evil')).toBe('keywords=boost');
  });
});

describe('validateGroupText', () => {
  it('trims the name and description', () => {
    expect(validateGroupText({ name: '  Cheap pressure boost attacks ', description: ' why ' })).toEqual({
      ok: true, value: { name: 'Cheap pressure boost attacks', description: 'why' },
    });
  });

  it('needs a name', () => {
    expect(validateGroupText({ name: ' ' }).ok).toBe(false);
  });

  it('refuses a name that is too long', () => {
    expect(validateGroupText({ name: 'x'.repeat(GROUP_NAME_MAX + 1) }).ok).toBe(false);
  });

  it('stores an empty description as none', () => {
    expect(validateGroupText({ name: 'N', description: '' })).toEqual({ ok: true, value: { name: 'N', description: null } });
  });
});
