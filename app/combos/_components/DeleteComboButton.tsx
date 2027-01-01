"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

/** Admin only (the page shows it to admins, and the API refuses everyone else). */
export function DeleteComboButton({ comboId }: { comboId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/combos/${encodeURIComponent(comboId)}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || 'Could not delete this combo');
        return;
      }
      router.push('/combos');
      router.refresh();
    } catch {
      setError('Could not delete this combo');
    } finally {
      setBusy(false);
    }
  };

  if (!confirming) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setConfirming(true)}>
        Delete
      </Button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-sm">Delete this combo for everyone?</span>
      <Button type="button" variant="destructive" size="sm" onClick={remove} disabled={busy}>
        {busy ? 'Deleting…' : 'Yes, delete'}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
        Cancel
      </Button>
      {error && <span role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</span>}
    </span>
  );
}
