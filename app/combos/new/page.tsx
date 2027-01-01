import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { COMBO_WRITE_ROLLOUT, canWriteCombos } from '@/lib/combos/combo-rules';
import { comboViewer } from '../_viewer';
import { NewComboForm } from '../_components/NewComboForm';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Add a combo | FaB Bazaar' };

// Adding a combo (from one of your own recorded games) follows
// COMBO_WRITE_ROLLOUT: admins only for now, later any signed-in player.
export default async function NewComboPage() {
  const viewer = await comboViewer();
  if (!viewer && COMBO_WRITE_ROLLOUT === 'everyone') redirect(`/auth/login?callbackUrl=${encodeURIComponent('/combos/new')}`);
  if (!canWriteCombos(viewer)) redirect('/combos');
  return (
    <main className="container mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-bold">Add a combo</h1>
      <p className="mt-1 mb-6 text-gray-600 dark:text-gray-400">
        Pick a turn from one of your recorded games. The cards and the order come from the game itself.
      </p>
      <NewComboForm />
    </main>
  );
}
