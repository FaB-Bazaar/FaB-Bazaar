import { describe, it, expect } from 'vitest';
import huntsman from '@/lib/articles/__fixtures__/combo-turn-huntsman.json';
import { comboTurnOptions, toPublicCombo } from './public-combo';

const combo = {
  id: 'abc123',
  authorId: 'internal-user-id',
  authorUsername: 'dc_mistercakes',
  title: 'Five Mechanoid swings',
  description: null,
  heroId: 'maxx_the_hype_nitro',
  opponentHeroId: 'arakni_huntsman',
  snapshot: { turn: 8, steps: [] } as any,
  captions: ['one'],
  printings: null,
  stepCards: null,
  synergyId: null,
  cards: [{ cardUniqueId: 'c1', name: 'Hit the Gas', pitch: 3, imageUrl: null, printingId: 'p1', isKey: true }],
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-02T10:00:00Z'),
};

describe('toPublicCombo (what anyone may see)', () => {
  it('shows the author by display name and never by internal id', () => {
    const out = toPublicCombo(combo, null);
    expect(out.author).toBe('mistercakes');
    expect(JSON.stringify(out)).not.toContain('internal-user-id');
    expect(out).not.toHaveProperty('authorId');
  });

  it('keeps the turn, captions, cards and dates', () => {
    const out = toPublicCombo(combo, null);
    expect(out).toMatchObject({
      id: 'abc123',
      title: 'Five Mechanoid swings',
      heroId: 'maxx_the_hype_nitro',
      captions: ['one'],
      cards: combo.cards,
      createdAt: '2026-12-01T10:00:00.000Z',
    });
    expect(out.snapshot.turn).toBe(8);
  });

  it('tells a signed-out visitor they can change nothing', () => {
    expect(toPublicCombo(combo, null)).toMatchObject({ canEdit: false, canDelete: false });
  });

  it('lets the author edit but not delete', () => {
    const out = toPublicCombo(combo, { userId: 'internal-user-id', isSuperAdmin: false });
    expect(out).toMatchObject({ canEdit: true, canDelete: false });
  });

  it('lets an admin edit and delete', () => {
    const out = toPublicCombo(combo, { userId: 'admin', isSuperAdmin: true });
    expect(out).toMatchObject({ canEdit: true, canDelete: true });
  });

  it('has no author for a combo whose account is gone', () => {
    expect(toPublicCombo({ ...combo, authorId: null, authorUsername: null }, null).author).toBeNull();
  });
});

describe('comboTurnOptions (the turns a player can pick from a game)', () => {
  it('lists only the turns the player made plays on, in order, with how many', () => {
    const turns = comboTurnOptions(huntsman as any);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.map((t) => t.turn)).toEqual([...turns.map((t) => t.turn)].sort((a, b) => a - b));
    expect(turns.every((t) => t.plays > 0)).toBe(true);
    expect(turns.map((t) => t.turn)).toContain(8);
  });

  it('is empty for a game with no turn log', () => {
    expect(comboTurnOptions({} as any)).toEqual([]);
    expect(comboTurnOptions({ self: {} } as any)).toEqual([]);
  });
});
