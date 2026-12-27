// The /daily price ticker: last night's 24-hour moves across the whole market
// (gainers and decliners together), biggest move first. The 30-day signals
// (breakouts, steady risers) are left out — a ticker reads as "today".

type TickerSource<T> = { gainers: T[]; decliners: T[] };

export function tickerMovers<T extends { pctChange: number | null }>(
  market: TickerSource<T> | null | undefined,
): T[] {
  if (!market) return [];
  return [...market.gainers, ...market.decliners]
    .filter((m) => m.pctChange != null)
    .sort((a, b) => Math.abs(b.pctChange ?? 0) - Math.abs(a.pctChange ?? 0));
}
