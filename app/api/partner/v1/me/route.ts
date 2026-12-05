// GET /api/partner/v1/me — which FaB Bazaar account a token belongs to, so an
// app can show the player who they are linked as. Any partner token will do,
// whatever it may access. Only the public display name and profile link.
import { userService } from '@/lib/services';
import { partnerError, partnerOk, partnerRoute } from '@/lib/partner-api/route';
import { displayUsername, profileHref } from '@/lib/utils/display-username';

export const GET = partnerRoute(null, async ({ auth }) => {
  const user = await userService.findById(auth.userId);
  if (!user.success || !user.data?.username) {
    console.error('[PartnerAPI] me failed:', user.success ? 'no username' : user.error);
    return partnerError(500, 'internal_error', 'Could not load the account.');
  }
  return partnerOk({
    display_name: displayUsername(user.data.username),
    profile_url: profileHref(user.data.username),
  });
});
