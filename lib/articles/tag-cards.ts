// "Have Volzar link the cards" — the pure half, safe to import anywhere.
//
// The model is only asked WHICH words in the writer's text name a card. It
// never returns rewritten prose: parseCardMentions keeps a mention only when
// it is word-for-word in the text, the server checks the card is real, and
// applyCardTags wraps those words in <InlineCard> where they stand.

export interface CardMention {
  mention: string; // the writer's words, verbatim ("CnC", "red Pummel")
  card: string; // the full card name the model says it is
  pitch?: 1 | 2 | 3;
}

export interface CardTag {
  mention: string;
  printingId: string;
}

export const MAX_TAG_TEXT_CHARS = 12_000; // all texts of one request together
export const MAX_TAG_TEXTS = 40;
const MAX_MENTIONS = 80;
const MIN_MENTION_CHARS = 2;

export function buildTagCardsSystemPrompt(): string {
  return [
    'You find Flesh and Blood TCG card names in a tournament report so they can be linked.',
    'The user message is a JSON array of text passages written by a player.',
    'Reply with ONE JSON object only — no prose, no code fence: {"cards":[{"mention":"...","card":"...","pitch":"red"}]}',
    'mention: the words exactly as they appear in the passage (same spelling, same capitals, no added or dropped characters). Never correct or rewrite them.',
    'card: the full official card name those words mean. Expand nicknames and abbreviations ("CnC" → "Command and Conquer", "E-strike" → "Enlightened Strike").',
    'pitch: red, yellow or blue — ONLY when the player says the colour; include the colour word in the mention when it sits next to the name ("red Pummel"). Otherwise omit pitch.',
    'List each distinct mention once, even if it appears many times.',
    'Only list specific cards (including equipment and weapons). Do not list heroes, classes, keywords, tokens in general, or words you are not sure name a card.',
    'If there are no cards, reply {"cards":[]}.',
  ].join('\n');
}

const PITCH_VALUES: Record<string, 1 | 2 | 3> = { red: 1, yellow: 2, blue: 3, '1': 1, '2': 2, '3': 3 };

export function parseCardMentions(reply: string, texts: string[]): CardMention[] {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? reply;
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  let obj: unknown;
  try { obj = JSON.parse(fenced.slice(start, end + 1)); } catch { return []; }
  const list = (obj as { cards?: unknown } | null)?.cards;
  if (!Array.isArray(list)) return [];

  const seen = new Set<string>();
  const out: CardMention[] = [];
  for (const entry of list) {
    if (out.length >= MAX_MENTIONS) break;
    if (!entry || typeof entry !== 'object') continue;
    const { mention, card, pitch } = entry as Record<string, unknown>;
    if (typeof mention !== 'string' || typeof card !== 'string') continue;
    const name = card.trim();
    if (mention.trim().length < MIN_MENTION_CHARS || mention !== mention.trim() || !name) continue;
    if (/[<>\n\r`]/.test(mention)) continue;
    if (seen.has(mention) || !texts.some((t) => t.includes(mention))) continue;
    seen.add(mention);
    const pitchValue = PITCH_VALUES[String(pitch ?? '').toLowerCase()];
    out.push(pitchValue ? { mention, card: name, pitch: pitchValue } : { mention, card: name });
  }
  return out;
}

// Parts of the text that are never touched: a card already linked, any other
// tag, a markdown link or image, and code.
const PROTECTED = /<InlineCard\b[^>]*>[\s\S]*?<\/InlineCard>|<[^>]+>|!?\[[^\]]*\]\([^)]*\)|`[^`]*`/g;
const SAFE_PRINTING_ID = /^[\w-]+$/;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function applyCardTags(text: string, tags: CardTag[]): { text: string; count: number } {
  const byMention = new Map<string, string>();
  for (const tag of tags) {
    if (tag.mention && SAFE_PRINTING_ID.test(tag.printingId) && !byMention.has(tag.mention)) {
      byMention.set(tag.mention, tag.printingId);
    }
  }
  if (byMention.size === 0) return { text, count: 0 };

  // Longest first, so "red Pummel" wins over "Pummel".
  const alternatives = [...byMention.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}])`, 'gu');

  let count = 0;
  const tagPiece = (piece: string) =>
    piece.replace(pattern, (found) => {
      count++;
      return `<InlineCard printingId="${byMention.get(found)}">${found}</InlineCard>`;
    });

  let out = '';
  let last = 0;
  for (const match of text.matchAll(PROTECTED)) {
    out += tagPiece(text.slice(last, match.index)) + match[0];
    last = match.index! + match[0].length;
  }
  out += tagPiece(text.slice(last));
  return { text: out, count };
}
