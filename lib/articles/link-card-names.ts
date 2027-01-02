// "Link the cards" — no AI: the writer's text is matched against the real
// card-name list and each name found is wrapped in <InlineCard> where it
// stands. Pure (the name list and printing ids are handed in), so it is safe
// to import anywhere. The words themselves are never changed.
//
// What counts as a card name in prose:
//   - a name of two or more words, however it is capitalised;
//   - a one-word name ("Pummel", "Might") only when capitalised mid-sentence,
//     or with a colour next to it — those words are ordinary English too. At
//     a sentence start it needs to be in bold or unmistakable ("Hyper-X3");
//   - a plural ("Sprocket Rockets") links as the card;
//   - words that are part of a hero's name are left alone ("Pleiades,
//     Superstar" does not link the card Superstar);
//   - a colour right before the name, or "(colour)" right after, is the pitch
//     and becomes part of the link, when the card is printed in that colour.
// When the writer names no colour for a card printed in several, the link
// shows the lowest (red) and says so in its words — "sink below (red)".
// Wrong links are cheap to undo (the editor lists every link with a Remove
// button), so this leans towards finding the card.

export interface CardNameEntry {
  name: string;
  pitches: Array<number | null>;
}

interface IndexedName {
  name: string;
  words: string[];
  pitches: Set<number>;
  skip?: boolean; // a name to step over without linking (heroes)
}

export interface CardNameIndex {
  byFirstWord: Map<string, IndexedName[]>; // longest name first
}

export interface CardNameMatch {
  start: number;
  end: number;
  card: string;
  pitch?: 1 | 2 | 3; // the colour the writer named, if any
  severalPitches?: boolean; // no colour named, and the card is printed in more than one
}

/** The printing picked for a match; `pitch` lets the link say which colour was picked. */
export type PickedPrinting = string | { printingId: string; pitch?: number | null };

const COLOUR_NAMES: Record<number, string> = { 1: 'red', 2: 'yellow', 3: 'blue' };

export const MAX_LINK_TEXT_CHARS = 50_000; // all texts of one request together
export const MAX_LINK_TEXTS = 40;

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const normalizeWord = (w: string) => w.toLowerCase().replace(/['’]/g, '');
const wordsOf = (s: string) => [...s.matchAll(WORD)].map((m) => normalizeWord(m[0]));

const COLOURS: Record<string, 1 | 2 | 3> = { red: 1, yellow: 2, blue: 3 };
// Parts of the text that are never touched: a card already linked, any other
// tag, a markdown link or image, and code.
const PROTECTED = /<InlineCard\b[^>]*>[\s\S]*?<\/InlineCard>|<[^>]+>|!?\[[^\]]*\]\([^)]*\)|`[^`]*`/g;
const NAME_GAP = /^[ \t,:–\/-]{1,4}$/; // what may sit between two words of one name
const SAFE_PRINTING_ID = /^[\w-]+$/;

export function buildCardNameIndex(entries: CardNameEntry[], opts: { exclude?: Iterable<string> } = {}): CardNameIndex {
  const byFirstWord = new Map<string, IndexedName[]>();
  const add = (item: IndexedName) => {
    if (item.words.length === 0) return;
    const list = byFirstWord.get(item.words[0]) ?? [];
    list.push(item);
    byFirstWord.set(item.words[0], list);
  };
  const excluded = new Set<string>();
  for (const name of opts.exclude ?? []) {
    const words = wordsOf(name);
    if (excluded.has(words.join(' '))) continue;
    excluded.add(words.join(' '));
    add({ name, words, pitches: new Set(), skip: true });
  }
  for (const entry of entries) {
    const words = wordsOf(entry.name);
    if (excluded.has(words.join(' '))) continue;
    add({ name: entry.name, words, pitches: new Set(entry.pitches.filter((p): p is number => p != null)) });
  }
  for (const list of byFirstWord.values()) list.sort((a, b) => b.words.length - a.words.length);
  return { byFirstWord };
}

/** True when nothing but spaces, quotes or brackets sits between the last sentence end and `at`. */
function startsSentence(text: string, at: number): boolean {
  for (let i = at - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === '\n' || ch === '.' || ch === '!' || ch === '?') return true;
    if (!/[\s"'“”‘’(\[*_]/.test(ch)) return false;
  }
  return true;
}

export function findCardNames(text: string, index: CardNameIndex): CardNameMatch[] {
  const protectedRanges = [...text.matchAll(PROTECTED)].map((m) => [m.index!, m.index! + m[0].length] as const);
  const tokens = [...text.matchAll(WORD)]
    .map((m) => ({ start: m.index!, end: m.index! + m[0].length, raw: m[0], word: normalizeWord(m[0]) }))
    .filter((t) => !protectedRanges.some(([from, to]) => t.start < to && t.end > from));

  const matches: CardNameMatch[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const candidates = index.byFirstWord.get(tokens[i].word)
      // A one-word name in the plural ("Pummels").
      ?? (tokens[i].word.endsWith('s')
        ? index.byFirstWord.get(tokens[i].word.slice(0, -1))?.filter((c) => c.words.length === 1 && !c.skip)
        : undefined);
    if (!candidates) continue;
    const hit = candidates.find((c) =>
      c.words.every((w, k) => {
        const word = tokens[i + k]?.word;
        // The last word may be a plural ("Sprocket Rockets").
        return (word === w || (k === c.words.length - 1 && !c.skip && word === `${w}s`))
          && (k === 0 || NAME_GAP.test(text.slice(tokens[i + k - 1].end, tokens[i + k].start)));
      }));
    if (!hit) continue;
    if (hit.skip) { i += hit.words.length - 1; continue; }

    const first = tokens[i];
    const last = tokens[i + hit.words.length - 1];
    let { start } = first;
    let { end } = last;
    let pitch: 1 | 2 | 3 | undefined;

    const before = tokens[i - 1];
    const colourBefore = before && COLOURS[before.word];
    const after = text.slice(end).match(/^ ?\((red|yellow|blue)\)/i);
    const colourAfter = after && COLOURS[after[1].toLowerCase()];
    const lastMatchEnd = matches.length ? matches[matches.length - 1].end : 0;
    if (colourBefore && hit.pitches.has(colourBefore) && before.start >= lastMatchEnd && /^[ \t]+$/.test(text.slice(before.end, start))) {
      pitch = colourBefore;
      start = before.start;
    } else if (after && colourAfter && hit.pitches.has(colourAfter)) {
      pitch = colourAfter;
      end += after[0].length;
    }

    // A one-word name is an ordinary word too: take it only when it reads as a name.
    if (hit.words.length === 1 && !pitch) {
      const capitalised = first.raw[0] !== first.raw[0].toLowerCase();
      const unmistakable = /[\p{N}-]|.\p{Lu}/u.test(first.raw); // Hyper-X3, MetEx, T-Bone
      const bold = text.slice(0, first.start).endsWith('**') && text.slice(first.end).startsWith('**');
      if (!capitalised || (startsSentence(text, first.start) && !unmistakable && !bold)) continue;
    }

    matches.push(pitch
      ? { start, end, card: hit.name, pitch }
      : { start, end, card: hit.name, pitch: undefined, ...(hit.pitches.size > 1 ? { severalPitches: true } : {}) });
    i += hit.words.length - 1;
  }
  return matches;
}

/** Key of the printing lookup a match needs: the card, and the pitch if the writer named one. */
export function cardLinkKey(card: string, pitch: number | undefined): string {
  return `${card.toLowerCase()}|${pitch ?? ''}`;
}

export function applyCardLinks(
  text: string,
  matches: CardNameMatch[],
  printings: ReadonlyMap<string, PickedPrinting>,
): { text: string; count: number } {
  let out = '';
  let last = 0;
  let count = 0;
  for (const m of [...matches].sort((a, b) => a.start - b.start)) {
    const picked = printings.get(cardLinkKey(m.card, m.pitch));
    const printingId = typeof picked === 'string' ? picked : picked?.printingId;
    if (!printingId || !SAFE_PRINTING_ID.test(printingId) || m.start < last) continue;
    // The writer named no colour and there are several: say which one the link shows,
    // so a wrong guess is visible in the text (the editor's pitch dots change it).
    const colour = m.severalPitches && typeof picked === 'object' ? COLOUR_NAMES[picked.pitch ?? 0] : undefined;
    const words = text.slice(m.start, m.end) + (colour ? ` (${colour})` : '');
    out += `${text.slice(last, m.start)}<InlineCard printingId="${printingId}">${words}</InlineCard>`;
    last = m.end;
    count++;
  }
  return { text: out + text.slice(last), count };
}
