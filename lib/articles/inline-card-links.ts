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
