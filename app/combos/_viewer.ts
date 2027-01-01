import { auth } from '@/auth';
import { userService } from '@/lib/services';
import type { ComboActor } from '@/lib/combos/combo-rules';

/**
 * The signed-in visitor of a combos page, or null. The admin flag is read from
 * the database (the same check the API makes), not from the session cookie.
 */
export async function comboViewer(): Promise<ComboActor | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const role = await userService.hasRole(userId, 'isSuperAdmin');
  return { userId, isSuperAdmin: role.success && role.data === true };
}
