// components/wants/WantsListSettingsDialog.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  describeWantsListVisibility,
  type WantsListVisibility,
  type WantsListVisibilityLevel,
} from "@/lib/wants/list-visibility";

interface WantsListSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  listName: string;
  /** A buy list has no per-use switches: it is never used for matching or who-wants. */
  kind?: 'wants' | 'buylist';
  visibility: WantsListVisibility;
  /** Resolve with an error message to keep the dialog open, or null on success. */
  onSave: (visibility: WantsListVisibility) => Promise<string | null>;
}

const LEVELS: Array<{ value: WantsListVisibilityLevel; label: string }> = [
  { value: "public", label: "Public" },
  { value: "unlisted", label: "Unlisted" },
  { value: "private", label: "Private" },
];

const USES: Array<{ key: "allowInMatching" | "allowWhoWants" | "allowDiscordCommands"; label: string; help: string }> = [
  { key: "allowInMatching", label: "Trade matching", help: "Other people see when they have cards on this list." },
  { key: "allowWhoWants", label: "Who wants", help: "You show up when someone looks up who wants a card." },
  { key: "allowDiscordCommands", label: "Discord", help: "The Discord bot can show this list." },
];

/**
 * Who can see a wants list and what it is used for. A private list counts
 * only for its owner, so its per-use switches are shown off and disabled.
 */
export function WantsListSettingsDialog({
  open,
  onOpenChange,
  listName,
  kind,
  visibility,
  onSave,
}: WantsListSettingsDialogProps) {
  const [draft, setDraft] = useState<WantsListVisibility>(visibility);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start from the list's saved settings each time the dialog opens.
  useEffect(() => {
    if (open) {
      setDraft(visibility);
      setError(null);
    }
  }, [open]);

  const isPrivate = draft.level === "private";

  const save = async () => {
    if (busy) return;
    setBusy(true);
    const failure = await onSave(draft);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>List settings</DialogTitle>
          <DialogDescription>{listName}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <div className="space-y-2">
            <Label className="text-base">Who can see this list</Label>
            <RadioGroup
              value={draft.level}
              onValueChange={(level) => setDraft((d) => ({ ...d, level: level as WantsListVisibilityLevel }))}
              className="space-y-1"
            >
              {LEVELS.map(({ value, label }) => (
                <div key={value} className="flex items-center gap-2">
                  <RadioGroupItem value={value} id={`wants-list-level-${value}`} />
                  <Label htmlFor={`wants-list-level-${value}`} className="text-base font-normal cursor-pointer">
                    {label}
                  </Label>
                </div>
              ))}
            </RadioGroup>
            <p className="text-sm text-gray-600 dark:text-gray-300">{describeWantsListVisibility(draft.level, kind)}</p>
          </div>

          {kind === "buylist" ? (
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Buy lists are not used for trade matching or who-wants. People see this list, and the price on each
              card, when they open its link.
            </p>
          ) : (
          <div className="space-y-3">
            <Label className="text-base">Use this list for</Label>
            {USES.map(({ key, label, help }) => (
              <div key={key} className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <Label htmlFor={`wants-list-${key}`} className="text-base font-normal">
                    {label}
                  </Label>
                  <p className="text-sm text-gray-600 dark:text-gray-300">{help}</p>
                </div>
                <Switch
                  id={`wants-list-${key}`}
                  aria-label={label}
                  // A private list counts for nobody else: show the switches
                  // off and locked, but keep what was chosen for when it is
                  // made public or unlisted again.
                  checked={!isPrivate && draft[key]}
                  disabled={isPrivate}
                  onCheckedChange={(checked) => setDraft((d) => ({ ...d, [key]: checked }))}
                />
              </div>
            ))}
            {isPrivate && (
              <p className="text-sm text-gray-600 dark:text-gray-300">
                These are off while the list is private.
              </p>
            )}
          </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
