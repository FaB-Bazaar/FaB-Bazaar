/**
 * POST /api/volzar/tag-cards — "Have Volzar link the cards" in the article
 * writer.
 *
 * Body { texts: string[] }: the writer's text boxes. Returns { texts, linked }
 * — the same boxes, same order, with card names wrapped in <InlineCard>.
 * Writes nothing; the page puts the result back in its form.
 *
 * Signed-in session only; the limits, the model call and the checks live in
 * lib/ai/tag-cards.
 */
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { tagCardsInTexts } from '@/lib/ai/tag-cards';

export async function POST(req: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: { texts?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const texts = body?.texts;
  if (!Array.isArray(texts) || !texts.every((t): t is string => typeof t === 'string')) {
    return NextResponse.json({ error: 'texts must be a list of strings' }, { status: 400 });
  }

  const result = await tagCardsInTexts(user.id, texts);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ success: true, data: { texts: result.texts, linked: result.linked } });
}
