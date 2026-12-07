/**
 * Unit tests for the ONE wants-list visibility rule set
 * (lib/wants/list-visibility.ts).
 *
 * Agreed rule: a private list counts only for its owner. So unlike binders
 * (where a hidden binder can still produce trade matches), EVERY use of a
 * wants list by someone else needs a viewable level AND that use's flag.
 */
import { describe, it, expect } from 'vitest';
import {
  canAccessWantsList,
  normalizeWantsListVisibility,
  WANTS_LIST_PRESETS,
  wantsListShareNotice,
  describeWantsListVisibility,
  inCombinedWants,
  type WantsListPurpose,
} from './list-visibility';

const OWNER = 'owner-1';
const OTHER = 'viewer-2';
const ALL_ON = { allowInMatching: true, allowWhoWants: true, allowDiscordCommands: true };
const PURPOSES: WantsListPurpose[] = ['view', 'whoWants', 'matching', 'discord'];

const list = (level: string, flags: Partial<typeof ALL_ON> = ALL_ON) => ({
  userId: OWNER,
  visibility: { level, ...ALL_ON, ...flags },
});

describe('canAccessWantsList', () => {
  it('always lets the owner use their own list, whatever its settings', () => {
    const hidden = list('private', { allowInMatching: false, allowWhoWants: false, allowDiscordCommands: false });
    for (const purpose of PURPOSES) expect(canAccessWantsList(hidden, purpose, OWNER)).toBe(true);
  });

  it('a private list counts for nobody else, even with every flag on', () => {
    for (const purpose of PURPOSES) {
      expect(canAccessWantsList(list('private'), purpose, OTHER)).toBe(false);
      expect(canAccessWantsList(list('private'), purpose, undefined)).toBe(false);
    }
  });

  it('public and unlisted lists are open to others for every use that is switched on', () => {
    for (const level of ['public', 'unlisted']) {
      for (const purpose of PURPOSES) expect(canAccessWantsList(list(level), purpose, OTHER)).toBe(true);
    }
  });

  it('each flag switches off only its own use', () => {
    const noMatching = list('public', { allowInMatching: false });
    expect(canAccessWantsList(noMatching, 'matching', OTHER)).toBe(false);
    expect(canAccessWantsList(noMatching, 'whoWants', OTHER)).toBe(true);
    expect(canAccessWantsList(noMatching, 'view', OTHER)).toBe(true);

    const noWhoWants = list('public', { allowWhoWants: false });
    expect(canAccessWantsList(noWhoWants, 'whoWants', OTHER)).toBe(false);
    expect(canAccessWantsList(noWhoWants, 'matching', OTHER)).toBe(true);

    const noDiscord = list('public', { allowDiscordCommands: false });
    expect(canAccessWantsList(noDiscord, 'discord', OTHER)).toBe(false);
    expect(canAccessWantsList(noDiscord, 'view', OTHER)).toBe(true);
  });

  it('treats friends and unknown levels as private', () => {
    expect(canAccessWantsList(list('friends'), 'view', OTHER)).toBe(false);
    expect(canAccessWantsList(list('nonsense'), 'view', OTHER)).toBe(false);
  });
});

describe('normalizeWantsListVisibility', () => {
  it('accepts public, unlisted and private', () => {
    for (const level of ['public', 'unlisted', 'private']) {
      expect(normalizeWantsListVisibility({ level })).toEqual({ ok: true, value: { level } });
    }
  });

  it('refuses friends and unknown levels', () => {
    expect(normalizeWantsListVisibility({ level: 'friends' }).ok).toBe(false);
    expect(normalizeWantsListVisibility({ level: 'nonsense' }).ok).toBe(false);
  });

  it('keeps only real flags, and only when they are booleans', () => {
    expect(
      normalizeWantsListVisibility({ allowInMatching: false, allowWhoWants: 'yes', isDefault: true, userId: 'x' } as any)
    ).toEqual({ ok: true, value: { allowInMatching: false } });
  });
});

describe('WANTS_LIST_PRESETS', () => {
  it('"public" is fully open', () => {
    expect(WANTS_LIST_PRESETS.public).toEqual({
      kind: 'wants',
      visibility: { level: 'public', ...ALL_ON },
      hideValue: false,
    });
  });

});

describe('wantsListShareNotice (owner copies the link of a list)', () => {
  it('says nothing when other people can open the link', () => {
    expect(wantsListShareNotice(list('public'))).toBeNull();
    expect(wantsListShareNotice(list('unlisted'))).toBeNull();
  });

  it('tells the owner a private list\'s link only works for them, and how to fix it', () => {
    const notice = wantsListShareNotice(list('private'));
    expect(notice?.title).toMatch(/private/i);
    expect(notice?.description).toMatch(/only you can open it/i);
    expect(notice?.description).toMatch(/Unlisted/);
    expect(notice?.description).toMatch(/Public/);
  });
});

describe('describeWantsListVisibility (the one-line summary shown in settings)', () => {
  it('explains each level in plain words', () => {
    expect(describeWantsListVisibility('public')).toMatch(/anyone/i);
    expect(describeWantsListVisibility('unlisted')).toMatch(/link/i);
    expect(describeWantsListVisibility('private')).toMatch(/only you/i);
  });
});

describe('buy lists (a list of kind "buylist")', () => {
  const buyList = (level = 'public') => ({ ...list(level), kind: 'buylist' });

  it('can be opened at its own address like any public or unlisted list', () => {
    expect(canAccessWantsList(buyList('public'), 'view', OTHER)).toBe(true);
    expect(canAccessWantsList(buyList('unlisted'), 'view', OTHER)).toBe(true);
    expect(canAccessWantsList(buyList('private'), 'view', OTHER)).toBe(false);
  });

  it('never counts for who-wants, trade matching or Discord, even public with every switch on', () => {
    for (const purpose of ['whoWants', 'matching', 'discord'] as const) {
      expect(canAccessWantsList(buyList('public'), purpose, OTHER)).toBe(false);
    }
  });

  it('still counts for its owner', () => {
    for (const purpose of PURPOSES) expect(canAccessWantsList(buyList('public'), purpose, OWNER)).toBe(true);
  });

  it('is left out of the owner\'s combined wants as other people see them', () => {
    expect(inCombinedWants(buyList('public'), OTHER)).toBe(false);
    expect(inCombinedWants(list('public'), OTHER)).toBe(true);
    expect(inCombinedWants(list('private'), OTHER)).toBe(false);
    // the owner's own combined view has everything
    expect(inCombinedWants(buyList('public'), OWNER)).toBe(true);
    expect(inCombinedWants(list('private'), OWNER)).toBe(true);
  });
});

describe('WANTS_LIST_PRESETS.buyList', () => {
  it('is a public list of kind "buylist"', () => {
    expect(WANTS_LIST_PRESETS.buyList.kind).toBe('buylist');
    expect(WANTS_LIST_PRESETS.buyList.visibility.level).toBe('public');
  });

  it('leaves the default preset a plain public wants list', () => {
    expect(WANTS_LIST_PRESETS.public.kind).toBe('wants');
  });
});

describe('describeWantsListVisibility for a buy list', () => {
  it('never says a buy list counts for matching or who-wants', () => {
    for (const level of ['public', 'unlisted', 'private'] as const) {
      const text = describeWantsListVisibility(level, 'buylist');
      expect(text).not.toMatch(/counts for/i);
      expect(text).not.toMatch(/who wants/i);
    }
    expect(describeWantsListVisibility('public', 'buylist')).toMatch(/Anyone can see/);
    expect(describeWantsListVisibility('private', 'buylist')).toMatch(/Only you/);
  });

  it('keeps the wants-list wording when no kind is given', () => {
    expect(describeWantsListVisibility('public')).toMatch(/counts for trade matching/);
  });
});
