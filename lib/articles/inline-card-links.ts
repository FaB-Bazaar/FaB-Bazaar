// The <InlineCard printingId="…">words</InlineCard> links in a piece of
// article text: list them, and point one at another printing (the editor's
// "change pitch / change printing"). A link is addressed by its position in
// the text — the same card can be linked twice with different printings.

export interface InlineCardLink {
  printingId: string;
  label: string; // the writer's words inside the link
}

const LINK = /<InlineCard\s+printingId="([^"]+)"[^>]*>([\s\S]*?)<\/InlineCard>/g;
const SAFE_PRINTING_ID = /^[\w-]+$/;
const PITCH_COLOURS: Record<number, string> = { 1: 'red', 2: 'yellow', 3: 'blue' };

/**
 * A link's words with the pitch colour said in them: "zipper hit" → "zipper
 * hit (blue)". A colour the words already carry — "(red)" after, or "red"
 * in front — is swapped where it stands.
 */
export function labelWithPitch(label: string, pitch: number): string {
  const colour = PITCH_COLOURS[pitch];
  if (!colour) return label;
  if (/\((?:red|yellow|blue)\)\s*$/i.test(label)) return label.replace(/\((?:red|yellow|blue)\)(\s*)$/i, `(${colour})$1`);
  const leading = label.match(/^(red|yellow|blue)(\s)/i);
  if (leading) {
    const cased = leading[1][0] === leading[1][0].toUpperCase() ? colour[0].toUpperCase() + colour.slice(1) : colour;
    return cased + label.slice(leading[1].length);
  }
  return `${label} (${colour})`;
}

/** Point the link at that position at another pitch's printing, and say the colour in its words. */
export function setInlineCardPitch(text: string, index: number, printingId: string, pitch: number): string {
  if (!SAFE_PRINTING_ID.test(printingId)) return text;
  let position = -1;
  return text.replace(LINK, (whole, _id: string, label: string) => {
    position++;
    return position === index ? `<InlineCard printingId="${printingId}">${labelWithPitch(label, pitch)}</InlineCard>` : whole;
  });
}

export function listInlineCardLinks(text: string): InlineCardLink[] {
  return [...text.matchAll(LINK)].map((m) => ({ printingId: m[1], label: m[2] }));
}

export function replaceInlineCardPrinting(text: string, index: number, printingId: string): string {
  if (!SAFE_PRINTING_ID.test(printingId)) return text;
  let position = -1;
  return text.replace(LINK, (whole, current: string) => {
    position++;
    return position === index ? whole.replace(`printingId="${current}"`, `printingId="${printingId}"`) : whole;
  });
}

/** Turn the link at that position back into the writer's plain words. */
export function removeInlineCardLink(text: string, index: number): string {
  let position = -1;
  return text.replace(LINK, (whole, _id: string, label: string) => {
    position++;
    return position === index ? label : whole;
  });
}
