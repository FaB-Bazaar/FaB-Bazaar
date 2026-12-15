/**
 * POST /api/volzar/translate — the /opt "Volzar" scope.
 *
 * Body { q }: a plain-English card request. Returns { state } — an OptUiState
 * patch (chips + query + scope) the page dispatches, so "blue ninja go again"
 * becomes Pitch: Blue + Ninja + go again chips instead of a name search.
 *
 * Signed-in session only; the limits, the model call and the sanitising live in
 * lib/ai/translate-question (shared with Discord's /query).
 */
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { translateQuestion } from '@/lib/ai/translate-question';

export async function POST(req: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: { q?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }
  const q = typeof body?.q === 'string' ? body.q.trim() : '';
  if (!q) return NextResponse.json({ error: 'q is required' }, { status: 400 });

  const result = await translateQuestion(user.id, q, { freeFirst: true });
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ success: true, data: { state: result.state, filters: result.filters } });
}
