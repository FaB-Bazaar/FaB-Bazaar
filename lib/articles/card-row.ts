/**
 * A row of card images in an article text block:
 *
 *   <CardRow size="small">
 *     <CardImage printingId="…" name="Hyper Driver" />
 *   </CardRow>
 *
 * Pure helpers shared by the components that render it and the editor button
 * that writes it. The row hands its size down to its images through a CSS
 * variable, so a CardImage needs no size of its own.
 */

/** Image width in pixels for each size an author can pick. */
export const CARD_ROW_SIZES = {
  small: 140,
  medium: 200,
  large: 280,
} as const;

export type CardRowSize = keyof typeof CARD_ROW_SIZES;

export const DEFAULT_CARD_ROW_SIZE: CardRowSize = 'medium';

const WIDTH_VAR = '--card-image-width';

/** The size an author wrote, or null when it is missing or not one we know. */
export function normalizeCardRowSize(size: string | null | undefined): CardRowSize | null {
  const key = size?.trim().toLowerCase();
  return key && key in CARD_ROW_SIZES ? (key as CardRowSize) : null;
}

/** Inline style for a row: the width its images follow. Nothing for an unsized row. */
export function cardRowStyle(size: string | null | undefined): Record<string, string> | undefined {
  const known = normalizeCardRowSize(size);
  return known ? { [WIDTH_VAR]: `${CARD_ROW_SIZES[known]}px` } : undefined;
}

/** CSS width of one image: its own size, else the row's, else the default. */
export function cardImageWidth(size: string | null | undefined): string {
  const known = normalizeCardRowSize(size);
  if (known) return `${CARD_ROW_SIZES[known]}px`;
  return `var(${WIDTH_VAR}, ${CARD_ROW_SIZES[DEFAULT_CARD_ROW_SIZE]}px)`;
}

const escapeAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/[{}]/g, '');

/** The MDX the editor inserts for the cards an author picked. */
export function buildCardRowMdx(
  cards: Array<{ printingId: string; name: string }>,
  size: CardRowSize,
): string {
  if (cards.length === 0) return '';
  const images = cards.map(
    (card) => `  <CardImage printingId="${card.printingId}" name="${escapeAttribute(card.name)}" />`,
  );
  return [`<CardRow size="${size}">`, ...images, '</CardRow>'].join('\n');
}
