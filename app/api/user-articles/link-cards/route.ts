/**
 * POST /api/user-articles/link-cards — "Link the cards" in the article writer.
 *
 * Body { texts: string[] }: the writer's text boxes. Returns { texts, linked }
 * — the same boxes, same order, with the card names found in them wrapped in
 * <InlineCard>. Writes nothing; the page puts the result back in its form.
 *
 * No AI: the text is matched against the card-name list
 * (lib/articles/link-card-names) and never leaves the server.
 */
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import { printingsService } from '@/lib/services';
import { HERO_INFO, YOUNG_HERO_INFO } from '@/lib/fab-constants/heroes';
import {
  applyCardLinks,
  buildCardNameIndex,
  cardLinkKey,
  findCardNames,
  MAX_LINK_TEXT_CHARS,
  MAX_LINK_TEXTS,
  type CardNameIndex,
} from '@/lib/articles/link-card-names';

// The name list changes only when sets do.
const INDEX_TTL_MS = 10 * 60_000;
let cachedIndex: { index: CardNameIndex; at: number } | null = null;

async function loadIndex(): Promise<CardNameIndex | null> {
  if (cachedIndex && Date.now() - cachedIndex.at < INDEX_TTL_MS) return cachedIndex.index;
  const names = await printingsService.getScanNameIndex();
  if (!names.success) return null;
  // Heroes are not linked: "Kano" in a report is the opponent, not a card to show.
  const index = buildCardNameIndex(names.data, { exclude: [...Object.keys(HERO_INFO), ...Object.keys(YOUNG_HERO_INFO)] });
  cachedIndex = { index, at: Date.now() };
  return index;
}

interface ResolvedPrinting { printing_id: string; pitch?: number | null; language: string; image_url?: string | null }

/** The printing a link shows: English with an image first; with no pitch named, the lowest one (red). */
function pickPrinting(printings: ResolvedPrinting[]): ResolvedPrinting | undefined {
  const rank = (p: ResolvedPrinting) => (p.language === 'en' ? 0 : 2) + (p.image_url ? 0 : 1);
  return [...printings].sort((a, b) => rank(a) - rank(b) || (a.pitch ?? 0) - (b.pitch ?? 0))[0];
}

export async function POST(request: NextRequest) {
  let body: { texts?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }

  const authResult = await authenticateRequest(request, body);
  if (!authResult.success) {
    return NextResponse.json({ error: authResult.error }, { status: 401 });
  }

  const texts = body?.texts;
  if (!Array.isArray(texts) || texts.length > MAX_LINK_TEXTS || !texts.every((t): t is string => typeof t === 'string')) {
    return NextResponse.json({ error: 'texts must be a list of strings' }, { status: 400 });
  }
  if (texts.reduce((n, t) => n + t.length, 0) > MAX_LINK_TEXT_CHARS) {
    return NextResponse.json({ error: 'Too much text at once' }, { status: 400 });
  }

  const index = await loadIndex();
  if (!index) return NextResponse.json({ error: 'Could not load the card list' }, { status: 500 });

  const found = texts.map((text) => findCardNames(text, index));

  // One lookup per distinct (card, pitch).
  const lookups = new Map<string, { name: string; pitch?: number }>();
  for (const m of found.flat()) {
    const key = cardLinkKey(m.card, m.pitch);
    if (!lookups.has(key)) lookups.set(key, m.pitch ? { name: m.card, pitch: m.pitch } : { name: m.card });
  }
  if (lookups.size === 0) return NextResponse.json({ success: true, data: { texts, linked: 0 } });

  const resolved = await printingsService.bulkResolveByName([...lookups.values()], { frontFaceOnly: true });
  if (!resolved.success) return NextResponse.json({ error: resolved.error }, { status: 500 });

  const printings = new Map<string, { printingId: string; pitch?: number | null }>();
  for (const entry of resolved.data) {
    const pick = pickPrinting(entry.printings);
    if (pick) printings.set(cardLinkKey(entry.name, entry.pitch), { printingId: pick.printing_id, pitch: pick.pitch });
  }

  let linked = 0;
  const out = texts.map((text, i) => {
    const result = applyCardLinks(text, found[i], printings);
    linked += result.count;
    return result.text;
  });
  return NextResponse.json({ success: true, data: { texts: out, linked } });
}
