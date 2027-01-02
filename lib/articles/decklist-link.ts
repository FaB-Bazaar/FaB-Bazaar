// The optional decklist on a tournament report: one of the writer's FaB
// Bazaar decks (the decklist block shows it), or a link to a list kept
// elsewhere — Fabrary, mostly — which the article shows as a plain link.
// Pure: shared by the create page, the editors and the reader's page.

export type DecklistInput =
  | { kind: 'none' }
  | { kind: 'deck'; deckId: string } // a FaB Bazaar deck link
  | { kind: 'link'; url: string }
  | { kind: 'invalid' };

const OUR_HOSTS = new Set(['fabbazaar.app', 'www.fabbazaar.app']);

function webUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  // "fabrary.net/decks/…" pasted without its scheme
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.')) return null;
    return url;
  } catch {
    return null;
  }
}

/** What the writer pasted in the decklist box. */
export function parseDecklistInput(input: string): DecklistInput {
  if (!input.trim()) return { kind: 'none' };
  const url = webUrl(input);
  if (!url) return { kind: 'invalid' };
  if (OUR_HOSTS.has(url.hostname.toLowerCase())) {
    const deckId = /^\/decks\/([\w-]+)/.exec(url.pathname)?.[1];
    if (deckId) return { kind: 'deck', deckId };
  }
  return { kind: 'link', url: url.href };
}

interface DecklistSectionLike {
  deckId?: unknown;
  sections?: unknown;
  snapshot?: unknown;
  exportUrl?: unknown;
  [key: string]: unknown;
}

/** True when the authored `sections` JSON lists at least one card. */
function hasAuthoredCards(sections: unknown): boolean {
  if (typeof sections !== 'string' || !sections.trim()) return false;
  try {
    const parsed = JSON.parse(sections);
    return Array.isArray(parsed) && parsed.some((s) => Array.isArray(s?.cards) && s.cards.length > 0);
  } catch {
    return false;
  }
}

/**
 * For a decklist block that has only a link (no deck of ours to show): the
 * link and its wording. Null when the block shows a list itself, or the link
 * is not a web link.
 */
export function decklistLinkView(section: DecklistSectionLike | null | undefined): { url: string; label: string } | null {
  if (!section || section.deckId || section.snapshot || hasAuthoredCards(section.sections)) return null;
  const url = typeof section.exportUrl === 'string' ? webUrl(section.exportUrl) : null;
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const site = host === 'fabrary.net' ? 'Fabrary' : host;
  return { url: url.href, label: `View the decklist on ${site}` };
}
