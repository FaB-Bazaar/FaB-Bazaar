// lib/ads/article-ads.ts — Google AdSense runs on article pages and nowhere
// else. Pure and client-safe; the one mount point is app/articles/[author]/[slug].

/** Must match public/ads.txt (pinned in article-ads.test.ts). */
export const ADSENSE_PUBLISHER_ID = 'pub-8256117741560128';
export const ADSENSE_CLIENT = `ca-${ADSENSE_PUBLISHER_ID}`;
/** The horizontal anchor unit in the AdSense account. */
export const ARTICLE_AD_SLOT = '5669921819';

export interface ArticleAdViewer {
  /** The reader has answered the cookie banner. */
  consentGiven: boolean;
  /** The reader allowed advertising cookies. */
  advertising: boolean;
  /** Supporters never see ads. */
  isSupporter: boolean;
}

/**
 * Ads are opt-in: nothing from Google's ad servers loads until the reader has
 * allowed advertising cookies.
 */
export function shouldShowArticleAd(viewer: ArticleAdViewer): boolean {
  if (viewer.isSupporter) return false;
  return viewer.consentGiven && viewer.advertising;
}
