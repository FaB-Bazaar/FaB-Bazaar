/**
 * The link-preview text for a wants list's address (/wants/list/<id>).
 * Pure; `app/wants/list/[listId]/layout.tsx` fills it in.
 */

export interface WantsListPreviewInput {
  ownerName: string;
  listName: string;
  isDefault: boolean;
  /** Cards on the list. */
  total: number;
  /** Up to three card names, priciest first. */
  topNames: string[];
}

const CALL_TO_ACTION = 'Have a match in your binder? Start a trade.';

/**
 * What to show for a private or missing list, or when the lookup fails:
 * nothing about the owner, the list or its cards.
 */
export const WANTS_LIST_PREVIEW_FALLBACK = {
  title: 'Wants List - FaB Bazaar',
  description: `Browse a Flesh and Blood wants list on FaB Bazaar. ${CALL_TO_ACTION}`,
};

export function wantsListPreview(input: WantsListPreviewInput): { title: string; description: string } {
  const { ownerName, listName, isDefault, total, topNames } = input;

  // "Main" alone says nothing, so that list keeps the plain title.
  const title = isDefault ? `${ownerName}'s Wants List` : `${ownerName}'s wants: ${listName}`;

  const description =
    total > 0
      ? `${ownerName} is looking for ${total} card${total === 1 ? '' : 's'} on FaB Bazaar${
          topNames.length ? `, including ${topNames.join(', ')}` : ''
        }. ${CALL_TO_ACTION}`
      : `${ownerName}'s Flesh and Blood wants list on FaB Bazaar. ${CALL_TO_ACTION}`;

  return { title, description };
}
