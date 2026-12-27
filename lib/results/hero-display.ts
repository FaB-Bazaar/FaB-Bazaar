// How to show a hero that game results name by Talishar id: full card name,
// stylized portrait when we have one, and the card to fall back on for art.
import { HERO_INFO, YOUNG_HERO_INFO, HERO_NICKNAMES, TALISHAR_HERO_SLUGS, toHeroDisplayName } from '@/lib/fab-constants/heroes';
import { getHeroPortraitUrl } from '@/lib/fab-constants/heroPortraits';
import { toTalisharIdentifier } from '@/lib/utils';

export interface HeroDisplay {
  id: string;
  name: string;
  portraitUrl: string | null;
  cardUniqueId: string | null;
  /** Lowercase class / talent names from the hero roster; empty when unknown. */
  classes: string[];
  talents: string[];
}

let rosterById: Map<string, { key: string; shortName: string; cardUniqueId: string | null; classes: string[]; talents: string[] }> | null = null;

function roster() {
  if (!rosterById) {
    rosterById = new Map();
    for (const [key, info] of [...Object.entries(HERO_INFO), ...Object.entries(YOUNG_HERO_INFO)]) {
      const entry = {
        key, shortName: info.shortName, cardUniqueId: info.cardUniqueId ?? null,
        classes: info.classes, talents: info.talents,
      };
      rosterById.set(toTalisharIdentifier(key), entry);
      // Talishar's own spelling where it differs (Vetreiði → vetreidi).
      const slug = TALISHAR_HERO_SLUGS[key];
      if (slug && !rosterById.has(slug)) rosterById.set(slug, entry);
    }
  }
  return rosterById;
}

export function describeHero(talisharId: string): HeroDisplay {
  const known = roster().get(talisharId);
  // The curated name fixes casing/letters title-casing gets wrong ("Dash I/O").
  // Only when it is this card's own name: a young hero's short name can point
  // at the adult's full name.
  const curated = known ? (HERO_NICKNAMES as Record<string, string>)[known.shortName] : undefined;
  const name = curated && curated.toLowerCase() === known!.key
    ? curated
    : toHeroDisplayName(known?.key ?? talisharId.replace(/_/g, ' '));
  return {
    id: talisharId,
    name,
    portraitUrl: getHeroPortraitUrl(talisharId),
    cardUniqueId: known?.cardUniqueId ?? null,
    classes: known?.classes ?? [],
    talents: known?.talents ?? [],
  };
}
