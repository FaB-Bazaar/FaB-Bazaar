import type { CardGroup } from '@/lib/services/postgres/card-groups/PostgresCardGroupService';
import { canDeleteCombo, canEditCombo, type ComboActor } from '@/lib/combos/combo-rules';
import { displayUsername } from '@/lib/utils/display-username';

/** A card group as the API hands it out: author by display name, never by internal id. */
export type PublicCardGroup = Omit<CardGroup, 'authorId' | 'authorUsername' | 'createdAt' | 'updatedAt'> & {
  author: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
};

export function toPublicGroup(group: CardGroup, viewer: ComboActor | null): PublicCardGroup {
  const { authorId, authorUsername, createdAt, updatedAt, ...rest } = group;
  return {
    ...rest,
    author: authorUsername ? displayUsername(authorUsername) : null,
    createdAt: new Date(createdAt).toISOString(),
    updatedAt: new Date(updatedAt).toISOString(),
    canEdit: viewer ? canEditCombo(viewer, { authorId }) : false,
    canDelete: viewer ? canDeleteCombo(viewer) : false,
  };
}
