// GET /api/partner/v1/decks/{deckId} — one of the caller's decks, with its cards.
// {deckId} is the deck's public id. Only decks the caller owns or co-owns AND
// sent to this app (deck Settings → "Send to"); anything else is 404.
import { deckService } from '@/lib/services';
import { partnerError, partnerOk, partnerRoute } from '@/lib/partner-api/route';
import { toPartnerDeck } from '@/lib/partner-api/mappers';

export const GET = partnerRoute<{ deckId: string }>('decks:read', async ({ auth, params }) => {
  const sent = await deckService.listDeckIdsSentToApp(auth.userId, auth.clientId!);
  if (!sent.success) {
    console.error('[PartnerAPI] decks sent to app failed:', sent.error);
    return partnerError(500, 'internal_error', 'Could not load the deck.');
  }
  if (!sent.data.includes(params.deckId)) return partnerError(404, 'not_found', 'No such deck, or it is not sent to this app.');

  const result = await deckService.findByPublicId(params.deckId, auth.userId);
  if (!result.success) {
    console.error('[PartnerAPI] get deck failed:', result.error);
    return partnerError(500, 'internal_error', 'Could not load the deck.');
  }
  if (!result.data) return partnerError(404, 'not_found', 'No such deck.');
  return partnerOk(toPartnerDeck(result.data));
});
