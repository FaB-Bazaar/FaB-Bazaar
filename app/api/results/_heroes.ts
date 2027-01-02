// How to show heroes named by Talishar id: name, portrait, class and talent.
// Shared by the results matrix and the tier-list routes.
import { printingsService } from '@/lib/services';
import { describeHero } from '@/lib/results/hero-display';

export interface MatrixHero {
  name: string;
  portraitUrl: string | null;
  /** The portrait is a whole card image (no stylized portrait) and needs cropping. */
  isCardArt: boolean;
  /** Lowercase class / talent names — the page filters opposing heroes by them. */
  classes: string[];
  talents: string[];
}

export async function describeHeroesForDisplay(heroIds: Iterable<string>): Promise<Record<string, MatrixHero>> {
  const described = [...new Set(heroIds)].map(describeHero);

  // Heroes without a stylized portrait show their card art instead.
  const needCardArt = described.filter((h) => !h.portraitUrl && h.cardUniqueId);
  const cardArt = new Map<string, string>();
  if (needCardArt.length > 0) {
    const summaries = await printingsService.getCardSummariesByUniqueIds(
      needCardArt.map((h) => h.cardUniqueId!),
    );
    if (summaries.success) {
      for (const s of summaries.data) {
        if (s.representativeImageUrl) cardArt.set(s.cardUniqueId, s.representativeImageUrl);
      }
    }
  }

  const heroes: Record<string, MatrixHero> = {};
  for (const h of described) {
    const art = h.cardUniqueId ? cardArt.get(h.cardUniqueId) : undefined;
    heroes[h.id] = {
      name: h.name,
      portraitUrl: h.portraitUrl ?? art ?? null,
      isCardArt: !h.portraitUrl && !!art,
      classes: h.classes,
      talents: h.talents,
    };
  }
  return heroes;
}
