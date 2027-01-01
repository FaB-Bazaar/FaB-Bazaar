import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { comboService } from '@/lib/services';
import { toPublicCombo } from '@/lib/combos/public-combo';
import { canWriteCombos } from '@/lib/combos/combo-rules';
import { comboViewer } from '../../_viewer';
import { EditComboForm } from '../../_components/EditComboForm';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Edit combo | FaB Bazaar' };

type Props = { params: Promise<{ comboId: string }> };

// The author (or an admin) edits the title, notes, captions and the cards the
// combo is filed under. Anyone else is sent back to the combo.
export default async function EditComboPage({ params }: Props) {
  const { comboId } = await params;
  const viewer = await comboViewer();
  if (!viewer) redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/combos/${comboId}/edit`)}`);
  const result = await comboService.getCombo(comboId);
  if (!result.success || !result.data) notFound();
  const combo = toPublicCombo(result.data, viewer);
  if (!combo.canEdit || !canWriteCombos(viewer)) redirect(`/combos/${comboId}`);

  return (
    <main className="container mx-auto max-w-3xl px-4 py-8">
      <p className="mb-4 text-sm">
        <Link href={`/combos/${combo.id}`} className="underline">Back to the combo</Link>
      </p>
      <h1 className="mb-6 text-3xl font-bold">Edit combo</h1>
      <EditComboForm combo={combo} />
    </main>
  );
}
