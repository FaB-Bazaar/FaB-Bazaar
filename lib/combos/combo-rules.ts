/**
 * Rules for the shared combo library (migration 0148), with no database in
 * them: which cards a combo is filed under, who may change one, and what a
 * title / description / caption list may hold.
 *
 * A combo is one turn of a recorded game (the same snapshot an article
 * `combo-turn` section freezes), saved once so several articles and the card
 * pages can show it. Once writing is open to everyone (COMBO_WRITE_ROLLOUT), any
 * signed-in user may add one and edit their own; only an admin may delete.
 */

export interface ComboActor {
  userId: string;
  isSuperAdmin: boolean;
}

/**
 * Who may add and edit combos, card groups and synergies.
 *   'superadmin'  admins only (the first release: nothing is moderated yet)
 *   'everyone'    any signed-in user, on the website
 * Reading is public either way. Enforced by the API gate
 * (app/api/combos/_auth.ts); the pages use `canWriteCombos` to hide the
 * buttons from people the API would refuse.
 */
export type ComboWriteRollout = 'superadmin' | 'everyone';
export const COMBO_WRITE_ROLLOUT: ComboWriteRollout = 'superadmin';

export function canWriteCombos(actor: ComboActor | null, rollout: ComboWriteRollout = COMBO_WRITE_ROLLOUT): boolean {
  if (!actor?.userId) return false;
  return rollout === 'everyone' || actor.isSuperAdmin === true;
}

export const COMBO_TITLE_MAX = 120;
export const COMBO_DESCRIPTION_MAX = 2000;
export const COMBO_CAPTION_MAX = 500;

interface SnapshotSteps {
  steps?: Array<{ cardId: string; kind?: string; pitched?: Array<{ cardId: string }> }>;
}

/**
 * The game-log card ids a combo is filed under: everything played or pitched,
 * once each, in order of first appearance. The hero's own ability is left out.
 */
export function comboLoggedCardIds(snapshot: SnapshotSteps): string[] {
  const seen = new Set<string>();
  for (const step of snapshot?.steps ?? []) {
    if (step.kind !== 'hero' && step.cardId) seen.add(step.cardId);
    for (const pitch of step.pitched ?? []) {
      if (pitch.cardId) seen.add(pitch.cardId);
    }
  }
  return [...seen];
}

export function canEditCombo(actor: ComboActor, combo: { authorId: string | null }): boolean {
  if (actor.isSuperAdmin) return true;
  return Boolean(actor.userId) && actor.userId === combo.authorId;
}

/** Deleting is an admin action: authors can edit their combos, never remove them. */
export function canDeleteCombo(actor: ComboActor): boolean {
  return actor.isSuperAdmin === true;
}

export interface ComboText {
  title: string;
  description: string | null;
  captions?: string[];
}

export function validateComboText(
  input: { title?: unknown; description?: unknown; captions?: unknown },
  stepCount?: number,
): { ok: true; value: ComboText } | { ok: false; error: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) return { ok: false, error: 'A combo needs a title' };
  if (title.length > COMBO_TITLE_MAX) {
    return { ok: false, error: `Title is too long (${COMBO_TITLE_MAX} characters at most)` };
  }

  let description: string | null = null;
  if (input.description != null) {
    if (typeof input.description !== 'string') return { ok: false, error: 'Description must be text' };
    description = input.description.trim() || null;
    if (description && description.length > COMBO_DESCRIPTION_MAX) {
      return { ok: false, error: `Description is too long (${COMBO_DESCRIPTION_MAX} characters at most)` };
    }
  }

  const value: ComboText = { title, description };
  if (input.captions !== undefined) {
    const captions = input.captions;
    if (!Array.isArray(captions) || captions.some((c) => typeof c !== 'string')) {
      return { ok: false, error: 'Captions must be a list of text, one per step' };
    }
    if (stepCount !== undefined && captions.length > stepCount) {
      return { ok: false, error: `This turn has ${stepCount} steps; got ${captions.length} captions` };
    }
    if (captions.some((c) => c.length > COMBO_CAPTION_MAX)) {
      return { ok: false, error: `A caption is too long (${COMBO_CAPTION_MAX} characters at most)` };
    }
    value.captions = captions as string[];
  }
  return { ok: true, value };
}
