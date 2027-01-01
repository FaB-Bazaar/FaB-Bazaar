import { describe, it, expect } from 'vitest';
import {
  COMBO_TITLE_MAX,
  COMBO_WRITE_ROLLOUT,
  canDeleteCombo,
  canWriteCombos,
  canEditCombo,
  comboLoggedCardIds,
  validateComboText,
} from './combo-rules';

const step = (cardId: string, pitched: string[] = []) => ({
  cardId,
  name: cardId,
  imageUrl: null,
  kind: 'attack' as const,
  pitched: pitched.map((p) => ({ cardId: p, name: p, pitch: 3, imageUrl: null })),
});

describe('comboLoggedCardIds (the cards a combo is filed under)', () => {
  it('lists every card played or pitched once, in the order it first appears', () => {
    const ids = comboLoggedCardIds({
      steps: [
        step('throttle_red', ['teklo_trebuchet_2000_blue']),
        step('hit_the_gas_blue'),
        step('nitro_mechanoidc'),
        step('nitro_mechanoidc'),
        step('cogwerx_prong_bot_yellow', ['teklo_trebuchet_2000_blue']),
      ],
    });
    expect(ids).toEqual([
      'throttle_red',
      'teklo_trebuchet_2000_blue',
      'hit_the_gas_blue',
      'nitro_mechanoidc',
      'cogwerx_prong_bot_yellow',
    ]);
  });

  it('leaves the hero ability step out: every combo of that hero would list it', () => {
    const ids = comboLoggedCardIds({
      steps: [{ ...step('maxx_the_hype_nitro'), kind: 'hero' as const }, step('throttle_red')],
    });
    expect(ids).toEqual(['throttle_red']);
  });

  it('copes with a snapshot that has no steps', () => {
    expect(comboLoggedCardIds({ steps: [] })).toEqual([]);
    expect(comboLoggedCardIds({} as any)).toEqual([]);
  });
});

describe('who may change a combo', () => {
  const combo = { authorId: 'author-1' };

  it('lets the author edit their own combo', () => {
    expect(canEditCombo({ userId: 'author-1', isSuperAdmin: false }, combo)).toBe(true);
  });

  it('keeps another user from editing it', () => {
    expect(canEditCombo({ userId: 'someone-else', isSuperAdmin: false }, combo)).toBe(false);
  });

  it('lets an admin edit any combo, including one whose author is gone', () => {
    expect(canEditCombo({ userId: 'admin', isSuperAdmin: true }, combo)).toBe(true);
    expect(canEditCombo({ userId: 'admin', isSuperAdmin: true }, { authorId: null })).toBe(true);
  });

  it('does not treat a missing author as "everyone"', () => {
    expect(canEditCombo({ userId: '', isSuperAdmin: false }, { authorId: null })).toBe(false);
    expect(canEditCombo({ userId: '', isSuperAdmin: false }, { authorId: '' })).toBe(false);
  });

  it('lets only an admin delete, never the author', () => {
    expect(canDeleteCombo({ userId: 'author-1', isSuperAdmin: false })).toBe(false);
    expect(canDeleteCombo({ userId: 'admin', isSuperAdmin: true })).toBe(true);
  });
});

describe('validateComboText', () => {
  it('trims a good title and description', () => {
    expect(validateComboText({ title: '  Five Mechanoid swings  ', description: ' note ' })).toEqual({
      ok: true,
      value: { title: 'Five Mechanoid swings', description: 'note' },
    });
  });

  it('needs a title', () => {
    expect(validateComboText({ title: '   ' })).toEqual({ ok: false, error: 'A combo needs a title' });
  });

  it('refuses a title that is too long', () => {
    const out = validateComboText({ title: 'x'.repeat(COMBO_TITLE_MAX + 1) });
    expect(out.ok).toBe(false);
  });

  it('stores an empty description as none', () => {
    expect(validateComboText({ title: 'T', description: '  ' })).toEqual({
      ok: true,
      value: { title: 'T', description: null },
    });
  });

  it('refuses captions that are not a list of strings, or more than the steps', () => {
    expect(validateComboText({ title: 'T', captions: 'nope' as any }, 3).ok).toBe(false);
    expect(validateComboText({ title: 'T', captions: ['a', 1 as any] }, 3).ok).toBe(false);
    expect(validateComboText({ title: 'T', captions: ['a', 'b', 'c', 'd'] }, 3).ok).toBe(false);
    expect(validateComboText({ title: 'T', captions: ['a', 'b'] }, 3)).toEqual({
      ok: true,
      value: { title: 'T', description: null, captions: ['a', 'b'] },
    });
  });
});

describe('who may add combos, card groups and synergies (the rollout)', () => {
  it('is open to admins only for now', () => {
    // Opening it to every signed-in user is a deliberate step: flip the constant
    // and this test together, once there is a delete screen and a rate limit.
    expect(COMBO_WRITE_ROLLOUT).toBe('superadmin');
  });

  it('lets an admin write', () => {
    expect(canWriteCombos({ userId: 'boss', isSuperAdmin: true })).toBe(true);
  });

  it('keeps a signed-in user who is not an admin from writing', () => {
    expect(canWriteCombos({ userId: 'u1', isSuperAdmin: false })).toBe(false);
  });

  it('keeps a signed-out visitor from writing', () => {
    expect(canWriteCombos(null)).toBe(false);
  });

  it('would let any signed-in user write once opened to everyone', () => {
    expect(canWriteCombos({ userId: 'u1', isSuperAdmin: false }, 'everyone')).toBe(true);
    expect(canWriteCombos(null, 'everyone')).toBe(false);
    expect(canWriteCombos({ userId: '', isSuperAdmin: false }, 'everyone')).toBe(false);
  });
});
