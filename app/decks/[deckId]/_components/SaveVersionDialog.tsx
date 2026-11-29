"use client";

// "Save as version N" from the deck header (editors): an optional note, then
// the deck's cards are saved as the next version. Saving never changes the
// deck. A list that matches a saved version is not saved twice — the server
// answers with that version instead.

import { useEffect, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MAX_VERSION_LABEL_LENGTH } from "@/lib/deck/deck-versions";

export default function SaveVersionDialog({ open, onOpenChange, nextNumber, basedOn, onSave }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The number the new version will get. */
  nextNumber: number;
  /** The version the changes were made on, for the description; null = none. */
  basedOn: number | null;
  /** Resolves to an error message, or null when saved. */
  onSave: (label: string | undefined) => Promise<string | null>;
}) {
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setLabel(""); setError(null); } }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const failure = await onSave(label.trim() || undefined);
    setSaving(false);
    if (failure) setError(failure);
    else onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Save as version {nextNumber}</DialogTitle>
            <DialogDescription>
              {basedOn != null
                ? `Keeps this list as a new version ${nextNumber}. Version ${basedOn} stays as it was — to change version ${basedOn} itself, use Update version ${basedOn} instead.`
                : `Keeps this list as version ${nextNumber}. You can come back to it any time from the version menu.`}
            </DialogDescription>
          </DialogHeader>
          <div>
            <label htmlFor="save-version-note" className="block text-sm font-medium text-gray-800 dark:text-gray-200">Name (optional)</label>
            <input
              id="save-version-note"
              type="text"
              autoFocus
              value={label}
              onChange={e => setLabel(e.target.value)}
              maxLength={MAX_VERSION_LABEL_LENGTH}
              placeholder="e.g. More blue, no Arcane Barrier"
              className="mt-1 w-full rounded-sm border border-gray-400 bg-white px-2 py-1.5 text-sm text-gray-900 placeholder:text-gray-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:placeholder:text-gray-400"
            />
          </div>
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <DialogFooter>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-sm border border-gray-400 bg-gray-100 px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-sm bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50"
            >
              {saving ? "Saving…" : `Save version ${nextNumber}`}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
