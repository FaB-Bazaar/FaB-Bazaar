// GET /api/partner/v1/decks — the caller's decks (summaries), only those the
// player sent to this app (deck Settings → "Send to").
import { deckService } from '@/lib/services';
import { partnerError, partnerOk, partnerRoute } from '@/lib/partner-api/route';
import { toPartnerDeckSummary } from '@/lib/partner-api/mappers';

export const GET = partnerRoute('decks:read', async ({ auth }) => {
  const [result, sent] = await Promise.all([
    deckService.listUserDecksBasic(auth.userId),
    deckService.listDeckIdsSentToApp(auth.userId, auth.clientId!),
  ]);
  if (!sent.success) {
    console.error('[PartnerAPI] decks sent to app failed:', sent.error);
    return partnerError(500, 'internal_error', 'Could not load decks.');
  }
  if (!result.success) {
    console.error('[PartnerAPI] list decks failed:', result.error);
    return partnerError(500, 'internal_error', 'Could not load decks.');
  }
  const sentIds = new Set(sent.data);
  return partnerOk(result.data.filter(deck => sentIds.has(deck.publicId)).map(toPartnerDeckSummary));
});
