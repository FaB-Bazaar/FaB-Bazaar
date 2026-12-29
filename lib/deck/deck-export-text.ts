// Plain-text deck list for "Copy list" / "Export", shared by the classic deck
// page and the rail page's Options menu. Laid out like a FaBrary export so it
// pastes back into our own importer (lib/browse/parsers/fabrary-deck-parser):
//
//   Name: …  /  Hero: …  /  Format: …
//   Arena cards   — weapons and equipment
//   Deck cards    — the main deck
//   Inventory     — the inventory zone, FaB's sideboard (FaBrary has no such section)
//
// Each line is "Nx Name (colour)", printings of the same card merged within a
// section. The benched (maybe) pile and tokens are never exported.
//
// Arena vs deck is decided by card type (classifyDeckZone, the deck editor's
// rule), not by the stored zone: equipment has been stored under the main deck
// by several add paths and would otherwise be listed under "Deck cards".

import type { DeckDTO, DeckPrintingDTO } from '@/lib/services/contracts/IDeckService'
import { classifyDeckZone } from './classify-deck-zone'

const PITCH_LABEL: Record<number, string> = { 1: '(red)', 2: '(yellow)', 3: '(blue)' };

const cardName = (card: DeckPrintingDTO): string =>
  card.printingDetails?.display_name || card.printingDetails?.name || card.printingId;

function sectionLines(cards: DeckPrintingDTO[]): string[] {
  const rows = new Map<string, { name: string; pitch: number; quantity: number }>();
  for (const card of cards) {
    const name = cardName(card);
    const pitch = PITCH_LABEL[card.printingDetails?.pitch ?? 0] ? (card.printingDetails!.pitch as number) : 0;
    const key = `${name}|${pitch}`;
    const row = rows.get(key) ?? { name, pitch, quantity: 0 };
    row.quantity += card.quantity ?? 1;
    rows.set(key, row);
  }
  return [...rows.values()]
    .sort((a, b) => a.pitch - b.pitch || a.name.localeCompare(b.name))
    .map(r => `${r.quantity}x ${r.name}${r.pitch ? ` ${PITCH_LABEL[r.pitch]}` : ''}`);
}

export function buildDeckExportText(deck: DeckDTO): string {
  const hero = deck.heroName || (deck.hero?.[0] ? cardName(deck.hero[0]) : '');
  const header = [
    deck.name ? `Name: ${deck.name}` : '',
    hero ? `Hero: ${hero}` : '',
    deck.format ? `Format: ${deck.format}` : '',
  ].filter(Boolean);

  const blocks: string[][] = header.length > 0 ? [header] : [];
  const arena: DeckPrintingDTO[] = [];
  const library: DeckPrintingDTO[] = [];
  for (const category of ['equipment', 'maindeck'] as const) {
    for (const card of (deck[category] ?? []) as DeckPrintingDTO[]) {
      const zone = classifyDeckZone(card, category);
      if (zone === 'weapon' || zone === 'equipment') arena.push(card);
      else if (zone === 'maindeck') library.push(card);
      // a hero card stored in a card zone is already the "Hero:" line
    }
  }
  const sections: Array<[string, DeckPrintingDTO[]]> = [
    ['Arena cards', arena],
    ['Deck cards', library],
    ['Inventory', (deck.inventory ?? []) as DeckPrintingDTO[]],
  ];
  for (const [label, cards] of sections) {
    const lines = sectionLines(cards);
    if (lines.length > 0) blocks.push([label, ...lines]);
  }
  return blocks.map(block => block.join('\n')).join('\n\n');
}
