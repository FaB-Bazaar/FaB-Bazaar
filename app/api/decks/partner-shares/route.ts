// /api/decks/partner-shares — the deck list's "send to" switches in one read:
// the signed-in player's connected apps that can receive decks (partner game
// clients such as Cintari) and, per deck, which of them get it. Changing one
// goes through /api/decks/[deckId]/partner-shares (PUT).
//
// Session only, like that route: an app must never be able to send itself decks.
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { deckService, oauthService } from '@/lib/services';
import { appsThatCanPlay } from '@/lib/deck/partner-shares';

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const authorized = await oauthService.listAuthorizedApps(session.user.id);
  if (!authorized.success) return NextResponse.json({ error: 'Could not load your connected apps' }, { status: 500 });
  const apps = appsThatCanPlay(authorized.data);
  if (apps.length === 0) return NextResponse.json({ success: true, data: { apps: [], shares: {} } });

  const all = await deckService.listPartnerSharesForUser(session.user.id);
  if (!all.success) return NextResponse.json({ error: 'Could not load where your decks are sent' }, { status: 500 });

  // Only apps still connected: a share left behind by a disconnected app has no switch to show.
  const connected = new Set(apps.map(app => app.client_id));
  const shares: Record<string, string[]> = {};
  for (const [deckId, clientIds] of Object.entries(all.data)) {
    const live = clientIds.filter(id => connected.has(id));
    if (live.length > 0) shares[deckId] = live;
  }
  return NextResponse.json({ success: true, data: { apps, shares } });
}
