/**
 * Unit tests: the link-preview text for a wants list's address
 * (/wants/list/<id>), shown when the link is pasted into Discord etc.
 */
import { describe, it, expect } from 'vitest';
import { wantsListPreview, WANTS_LIST_PREVIEW_FALLBACK } from './list-preview';

describe('wantsListPreview', () => {
  it('names the owner and the list, and says how many cards with the priciest three', () => {
    const preview = wantsListPreview({
      ownerName: 'mistercakes', listName: 'Kano Deck', isDefault: false, total: 12,
      topNames: ['Command and Conquer', 'Art of War', 'Enlightened Strike'],
    });
    expect(preview.title).toBe("mistercakes's wants: Kano Deck");
    expect(preview.description).toBe(
      'mistercakes is looking for 12 cards on FaB Bazaar, including Command and Conquer, Art of War, Enlightened Strike. Have a match in your binder? Start a trade.'
    );
  });

  it('keeps the plain title for the Main list', () => {
    const preview = wantsListPreview({ ownerName: 'mistercakes', listName: 'Main', isDefault: true, total: 3, topNames: [] });
    expect(preview.title).toBe("mistercakes's Wants List");
  });

  it('says "1 card" for one card', () => {
    const preview = wantsListPreview({ ownerName: 'a', listName: 'L', isDefault: false, total: 1, topNames: ['Pummel'] });
    expect(preview.description).toContain('is looking for 1 card on FaB Bazaar, including Pummel.');
  });

  it('has a sensible description for an empty list', () => {
    const preview = wantsListPreview({ ownerName: 'a', listName: 'L', isDefault: false, total: 0, topNames: [] });
    expect(preview.description).toBe("a's Flesh and Blood wants list on FaB Bazaar. Have a match in your binder? Start a trade.");
  });
});

describe('WANTS_LIST_PREVIEW_FALLBACK (private, missing, or failed lookups)', () => {
  it('names no owner, no list and no cards', () => {
    expect(WANTS_LIST_PREVIEW_FALLBACK.title).toBe('Wants List - FaB Bazaar');
    expect(WANTS_LIST_PREVIEW_FALLBACK.description).not.toMatch(/looking for/);
  });
});
