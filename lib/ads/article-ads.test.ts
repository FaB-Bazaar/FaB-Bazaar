// lib/ads/article-ads.test.ts — Google AdSense runs on article pages and
// nowhere else. Pure rules + a contract check on who mounts the ad.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ADSENSE_CLIENT, ADSENSE_PUBLISHER_ID, shouldShowArticleAd } from './article-ads';

const ROOT = join(__dirname, '..', '..');

describe('shouldShowArticleAd', () => {
  const yes = { consentGiven: true, advertising: true, isSupporter: false };

  it('shows once the reader has allowed advertising cookies', () => {
    expect(shouldShowArticleAd(yes)).toBe(true);
  });
  it('stays off until the reader has answered the cookie banner', () => {
    expect(shouldShowArticleAd({ ...yes, consentGiven: false })).toBe(false);
  });
  it('stays off when advertising cookies are declined', () => {
    expect(shouldShowArticleAd({ ...yes, advertising: false })).toBe(false);
  });
  it('stays off for supporters', () => {
    expect(shouldShowArticleAd({ ...yes, isSupporter: true })).toBe(false);
  });
});

describe('publisher id', () => {
  it('ads.txt names the same publisher the ad tag uses', () => {
    const adsTxt = readFileSync(join(ROOT, 'public', 'ads.txt'), 'utf8').trim();
    expect(adsTxt).toBe(`google.com, ${ADSENSE_PUBLISHER_ID}, DIRECT, f08c47fec0942fa0`);
    expect(ADSENSE_CLIENT).toBe(`ca-${ADSENSE_PUBLISHER_ID}`);
  });
});

describe('an empty ad slot', () => {
  // Behaviour is pinned in a real browser (e2e/regression/article-ad.spec.ts);
  // this keeps the rule from being dropped in a refactor.
  it('the ad hides itself when Google marks the slot unfilled', () => {
    const src = readFileSync(join(ROOT, 'components', 'ads', 'article-ad.tsx'), 'utf8');
    expect(src).toContain('has-[ins[data-ad-status=unfilled]]:hidden');
  });
});

describe('site ownership', () => {
  // AdSense reviews the site before serving. The ad script only loads on
  // article pages after consent, so Google can't use it to confirm ownership;
  // this tag in every page's head does that and loads nothing.
  it('the root layout declares the AdSense account', () => {
    const layout = readFileSync(join(ROOT, 'app', 'layout.tsx'), 'utf8');
    expect(layout).toMatch(/'google-adsense-account':\s*ADSENSE_CLIENT/);
  });
});

describe('ads are on article pages only', () => {
  const SKIP = new Set(['node_modules', '.next', '.git', 'e2e', 'web-components', 'pipeline', 'public']);
  function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      if (SKIP.has(name)) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) sourceFiles(full, out);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
    }
    return out;
  }

  it('only the article page mounts the ad, and only the ad component loads Google ad code', () => {
    const mounts: string[] = [];
    const loaders: string[] = [];
    for (const dir of ['app', 'components', 'contexts', 'hooks']) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        const src = readFileSync(file, 'utf8');
        const rel = relative(ROOT, file);
        if (/components\/ads\/article-ad/.test(src)) mounts.push(rel);
        if (/googlesyndication|adsbygoogle/.test(src)) loaders.push(rel);
      }
    }
    expect(mounts).toEqual(['app/articles/[author]/[slug]/page.tsx']);
    expect(loaders).toEqual(['components/ads/article-ad.tsx']);
  });
});
