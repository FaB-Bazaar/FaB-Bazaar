// The writer's view of a text with card links: plain words, no tags or ids.
//
// The STORED text keeps its <InlineCard printingId="…">words</InlineCard>
// tags (what the article renders from). A text box shows toDisplayText() of
// it, and after each edit fromDisplayText() puts the tags back around the
// same words: an edit is one changed stretch, so a link before it stays put,
// a link after it moves with the text, and a link the edit cut into is
// dropped (its words changed — "Link cards" finds it again). Links are tracked
// by position, so two links on the same words keep their own printings.

const LINK = /(<InlineCard\s+printingId="[^"]+"[^>]*>)([\s\S]*?)<\/InlineCard>/g;

interface PlacedLink {
  start: number; // in the display text
  end: number;
  open: string; // the opening tag as stored
}

function parse(stored: string): { display: string; links: PlacedLink[] } {
  let display = '';
  let last = 0;
  const links: PlacedLink[] = [];
  for (const m of stored.matchAll(LINK)) {
    display += stored.slice(last, m.index);
    links.push({ start: display.length, end: display.length + m[2].length, open: m[1] });
    display += m[2];
    last = m.index! + m[0].length;
  }
  return { display: display + stored.slice(last), links };
}

/** What the text box shows: the stored text with each card link reduced to its words. */
export function toDisplayText(stored: string): string {
  return parse(stored).display;
}

/** The stored text for what the box now shows, given what was stored before the edit. */
export function fromDisplayText(display: string, previousStored: string): string {
  const old = parse(previousStored);
  if (display === old.display) return previousStored;

  const max = Math.min(display.length, old.display.length);
  let prefix = 0;
  while (prefix < max && display[prefix] === old.display[prefix]) prefix++;
  let suffix = 0;
  while (suffix < max - prefix && display[display.length - 1 - suffix] === old.display[old.display.length - 1 - suffix]) suffix++;

  const editEnd = old.display.length - suffix; // the edit replaced old.display[prefix, editEnd)
  const shift = display.length - old.display.length;
  const kept: PlacedLink[] = [];
  for (const link of old.links) {
    if (link.end <= prefix) kept.push(link);
    else if (link.start >= editEnd) kept.push({ ...link, start: link.start + shift, end: link.end + shift });
  }

  let out = '';
  let last = 0;
  for (const link of kept) {
    out += `${display.slice(last, link.start)}${link.open}${display.slice(link.start, link.end)}</InlineCard>`;
    last = link.end;
  }
  return out + display.slice(last);
}
