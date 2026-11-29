// Deck header size, broken down the way the deck's sections are (Equipment &
// weapons · Library · Inventory), with the total so nobody adds it up by hand.
export function deckSizeLabel(zones: { equipment: number; library: number; inventory: number }): string {
  const parts = [
    zones.equipment ? `${zones.equipment} equipment & weapons` : null,
    zones.library ? `${zones.library} library` : null,
    zones.inventory ? `${zones.inventory} inventory` : null,
  ].filter(Boolean);
  if (parts.length === 0) return '0 cards';
  if (parts.length === 1) return parts[0]!;
  return `${parts.join(' + ')} (${zones.equipment + zones.library + zones.inventory} total)`;
}
