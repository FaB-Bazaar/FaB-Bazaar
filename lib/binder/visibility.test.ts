/**
 * Unit tests for the ONE binder visibility rule set (lib/binder/visibility.ts).
 * Every server check and every write goes through these functions, so the
 * rules are pinned here once.
 */
import { describe, it, expect } from 'vitest';
import {
  isViewableLevel,
  resolveVisibilityLevel,
  canAccessBinder,
  levelForCreate,
  levelForUpdate,
  shareLinkNotice,
  tradeDiscoveryHint,
} from './visibility';

const OWNER = 'owner-1';
const OTHER = 'viewer-2';

const binder = (level: string | null | undefined, flags: Record<string, boolean> = {}, isPublic?: boolean) => ({
  userId: OWNER,
  isPublic,
  visibility: level === undefined ? undefined : { level, ...flags },
});

describe('isViewableLevel', () => {
  it('treats public and unlisted as viewable by other people', () => {
    expect(isViewableLevel('public')).toBe(true);
    expect(isViewableLevel('unlisted')).toBe(true);
  });

  it('treats private, friends and unknown levels as not viewable', () => {
    expect(isViewableLevel('private')).toBe(false);
    expect(isViewableLevel('friends')).toBe(false);
    expect(isViewableLevel('nonsense')).toBe(false);
  });
});

describe('resolveVisibilityLevel', () => {
  it('uses the level when one is present, ignoring the legacy boolean', () => {
    expect(resolveVisibilityLevel({ isPublic: true, visibility: { level: 'private' } })).toBe('private');
    expect(resolveVisibilityLevel({ isPublic: false, visibility: { level: 'unlisted' } })).toBe('unlisted');
  });

  it('falls back to the legacy boolean only when no level is present', () => {
    expect(resolveVisibilityLevel({ isPublic: true })).toBe('public');
    expect(resolveVisibilityLevel({ isPublic: false })).toBe('private');
    expect(resolveVisibilityLevel({ isPublic: false, visibility: { level: null } })).toBe('private');
  });

  it('defaults to private when neither field is present', () => {
    expect(resolveVisibilityLevel({})).toBe('private');
  });
});

describe('canAccessBinder', () => {
  it('always lets the owner in, whatever the level or flags', () => {
    const b = binder('private', { allowWhoHas: false, allowInMatching: false, allowDiscordCommands: false });
    for (const purpose of ['view', 'whoHas', 'matching', 'discord'] as const) {
      expect(canAccessBinder(b, purpose, OWNER)).toBe(true);
    }
  });

  it('view: public and unlisted are open to others, private is not', () => {
    expect(canAccessBinder(binder('public'), 'view', OTHER)).toBe(true);
    expect(canAccessBinder(binder('unlisted'), 'view', OTHER)).toBe(true);
    expect(canAccessBinder(binder('private'), 'view', OTHER)).toBe(false);
    expect(canAccessBinder(binder('private'), 'view', undefined)).toBe(false);
  });

  it('view: a private level wins over a stale legacy isPublic=true', () => {
    expect(canAccessBinder(binder('private', {}, true), 'view', OTHER)).toBe(false);
  });

  it('whoHas: needs a viewable level AND the flag', () => {
    expect(canAccessBinder(binder('public', { allowWhoHas: true }), 'whoHas', OTHER)).toBe(true);
    expect(canAccessBinder(binder('public', { allowWhoHas: false }), 'whoHas', OTHER)).toBe(false);
    expect(canAccessBinder(binder('private', { allowWhoHas: true }), 'whoHas', OTHER)).toBe(false);
  });

  it('matching: follows the flag alone, so a hidden binder can still match', () => {
    expect(canAccessBinder(binder('private', { allowInMatching: true }), 'matching', OTHER)).toBe(true);
    expect(canAccessBinder(binder('public', { allowInMatching: false }), 'matching', OTHER)).toBe(false);
  });

  it('discord: needs a viewable level AND the flag', () => {
    expect(canAccessBinder(binder('public', { allowDiscordCommands: true }), 'discord', OTHER)).toBe(true);
    expect(canAccessBinder(binder('unlisted', { allowDiscordCommands: true }), 'discord', OTHER)).toBe(true);
    expect(canAccessBinder(binder('public', { allowDiscordCommands: false }), 'discord', OTHER)).toBe(false);
  });

  it('discord: a private binder is shown to its owner only, even with the flag on', () => {
    const b = binder('private', { allowDiscordCommands: true });
    expect(canAccessBinder(b, 'discord', OTHER)).toBe(false);
    expect(canAccessBinder(b, 'discord', undefined)).toBe(false);
    expect(canAccessBinder(b, 'discord', OWNER)).toBe(true);
  });

  it('a missing flag counts as off for others', () => {
    expect(canAccessBinder(binder('public'), 'whoHas', OTHER)).toBe(false);
    expect(canAccessBinder(binder('public'), 'discord', OTHER)).toBe(false);
  });
});

describe('levelForCreate', () => {
  it('uses the given level', () => {
    expect(levelForCreate({ isPublic: true, visibility: { level: 'private' } })).toBe('private');
  });

  it('maps a legacy isPublic=false with no level to private', () => {
    expect(levelForCreate({ isPublic: false })).toBe('private');
  });

  it('defaults to public', () => {
    expect(levelForCreate({})).toBe('public');
    expect(levelForCreate({ isPublic: true })).toBe('public');
  });
});

describe('levelForUpdate', () => {
  it('returns undefined when the update does not touch visibility', () => {
    expect(levelForUpdate('public', { })).toBeUndefined();
    expect(levelForUpdate('public', { visibility: { allowWhoHas: false } })).toBeUndefined();
  });

  it('uses the given level over a legacy isPublic in the same update', () => {
    expect(levelForUpdate('public', { isPublic: true, visibility: { level: 'private' } })).toBe('private');
  });

  it('maps a legacy isPublic=false to private', () => {
    expect(levelForUpdate('public', { isPublic: false })).toBe('private');
    expect(levelForUpdate('unlisted', { isPublic: false })).toBe('private');
  });

  it('maps a legacy isPublic=true to public, but keeps an unlisted binder unlisted', () => {
    expect(levelForUpdate('private', { isPublic: true })).toBe('public');
    expect(levelForUpdate('unlisted', { isPublic: true })).toBe('unlisted');
    expect(levelForUpdate('public', { isPublic: true })).toBe('public');
  });
});

describe('shareLinkNotice', () => {
  it('says nothing for a binder other people can open', () => {
    expect(shareLinkNotice(binder('public'))).toBeNull();
    expect(shareLinkNotice(binder('unlisted'))).toBeNull();
  });

  it('tells the owner of a private binder that the link will not work for others, and how to fix it', () => {
    const notice = shareLinkNotice(binder('private'));
    expect(notice?.title).toMatch(/private/i);
    expect(notice?.description).toMatch(/Unlisted/);
    expect(notice?.description).toMatch(/Public/);
  });
});

describe('tradeDiscoveryHint', () => {
  const open = { allowWhoHas: true, allowInMatching: true };

  it('says nothing when the binder has no for-trade cards', () => {
    expect(tradeDiscoveryHint(binder('private', open), 0)).toBeNull();
  });

  it('says nothing when for-trade cards are fully discoverable', () => {
    expect(tradeDiscoveryHint(binder('public', open), 5)).toBeNull();
    expect(tradeDiscoveryHint(binder('unlisted', open), 5)).toBeNull();
  });

  it('flags a private binder: its for-trade cards are hidden from who-has', () => {
    const hint = tradeDiscoveryHint(binder('private', open), 5);
    expect(hint?.label).toBe('hidden from "who has"');
    expect(hint?.detail).toMatch(/private/i);
  });

  it('flags who-has turned off on a public binder', () => {
    const hint = tradeDiscoveryHint(binder('public', { allowWhoHas: false, allowInMatching: true }), 5);
    expect(hint?.label).toBe('hidden from "who has"');
    expect(hint?.detail).toMatch(/turned off/i);
  });

  it('flags trade matching turned off', () => {
    const hint = tradeDiscoveryHint(binder('public', { allowWhoHas: true, allowInMatching: false }), 5);
    expect(hint?.label).toBe('hidden from trade matching');
  });

  it('uses one short label when both are hidden', () => {
    const hint = tradeDiscoveryHint(binder('private', { allowWhoHas: false, allowInMatching: false }), 5);
    expect(hint?.label).toBe('hidden from trade search');
  });
});
