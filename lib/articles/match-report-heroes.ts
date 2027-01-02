// Hero names offered when filling in a match report's opponent hero (the
// create page's round list and the editor's match-report block). Adult and
// young heroes together — a Blitz or Silver Age report needs the young ones.

import { HERO_INFO, YOUNG_HERO_INFO, toHeroDisplayName } from '@/lib/fab-constants/heroes';

export function matchReportHeroNames(): string[] {
  const names = new Set<string>();
  for (const key of [...Object.keys(HERO_INFO), ...Object.keys(YOUNG_HERO_INFO)]) {
    names.add(toHeroDisplayName(key));
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}
