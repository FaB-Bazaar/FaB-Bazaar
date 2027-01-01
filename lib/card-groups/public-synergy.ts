import type { Synergy, SynergyForIngredient } from '@/lib/services/postgres/synergy/PostgresSynergyService';
import { canDeleteCombo, canEditCombo, type ComboActor } from '@/lib/combos/combo-rules';
import { displayUsername } from '@/lib/utils/display-username';

/** A synergy as the API hands it out: author by display name, never by internal id. */
export type PublicSynergy = Omit<Synergy, 'authorId' | 'authorUsername' | 'createdAt' | 'updatedAt'> & {
  author: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
};

export type PublicSynergyForIngredient = Omit<SynergyForIngredient, 'synergy'> & { synergy: PublicSynergy };

export function toPublicSynergy(synergy: Synergy, viewer: ComboActor | null): PublicSynergy {
  const { authorId, authorUsername, createdAt, updatedAt, ...rest } = synergy;
  return {
    ...rest,
    author: authorUsername ? displayUsername(authorUsername) : null,
    createdAt: new Date(createdAt).toISOString(),
    updatedAt: new Date(updatedAt).toISOString(),
    canEdit: viewer ? canEditCombo(viewer, { authorId }) : false,
    canDelete: viewer ? canDeleteCombo(viewer) : false,
  };
}
