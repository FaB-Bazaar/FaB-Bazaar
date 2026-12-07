// components/wants/WantsListSwitcher.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Check, Lock, MoreHorizontal, Pencil, Pin, PinOff, Plus, Settings, Trash2 } from "lucide-react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { WantsListSettingsDialog } from "@/components/wants/WantsListSettingsDialog";
import { WANTS_LIST_PRESETS, type WantsListVisibility } from "@/lib/wants/list-visibility";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface WantsListTab {
  id: string;
  name: string;
  isDefault: boolean;
  /** 'buylist' = cards the owner will pay for (each can carry a price). Omitted = a wants list. */
  kind?: 'wants' | 'buylist';
  /** Distinct cards on the list. */
  itemCount: number;
  visibility: WantsListVisibility;
  /** Shown in the navbar's Wants menu (once any list is pinned, only Main and pinned lists are). */
  pinnedInNav?: boolean;
}

/** How a new list starts out. */
export type WantsListPresetKey = keyof typeof WANTS_LIST_PRESETS;

interface WantsListSwitcherProps {
  lists: WantsListTab[];
  activeListId: string | null;
  onSelect: (list: WantsListTab) => void;
  /** Resolve with an error message to keep the dialog open, or null on success. */
  onCreate: (name: string, preset: WantsListPresetKey) => Promise<string | null>;
  onRename: (list: WantsListTab, name: string) => Promise<string | null>;
  onDelete: (list: WantsListTab) => Promise<string | null>;
  onSaveSettings: (list: WantsListTab, visibility: WantsListVisibility) => Promise<string | null>;
  /** Pin / unpin the list in the navbar's Wants menu. Omitted = no pin option. */
  onTogglePin?: (list: WantsListTab) => void;
  /** Bump to open the selected list's settings from outside (the share notice). */
  settingsRequest?: number;
  /** Bump to open the "New list" dialog from outside (the navbar's "New list"). */
  createRequest?: number;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400";

/**
 * The owner's wants lists as a row of tabs: pick one, create one, and rename
 * or delete the selected one. The selected tab is marked with a check and a
 * top border as well as colour.
 */
export function WantsListSwitcher({
  lists,
  activeListId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onSaveSettings,
  onTogglePin,
  createRequest = 0,
  settingsRequest = 0,
}: WantsListSwitcherProps) {
  const active = lists.find((l) => l.id === activeListId) ?? null;

  // "create" | "rename" share one name dialog
  const [nameDialog, setNameDialog] = useState<null | "create" | "rename">(null);
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<WantsListPresetKey>("public");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setName("");
    setPreset("public");
    setError(null);
    setNameDialog("create");
  };

  // Opened from outside: each bump of `createRequest` opens the dialog once.
  useEffect(() => {
    if (createRequest > 0) openCreate();
  }, [createRequest]);

  useEffect(() => {
    if (settingsRequest > 0) setSettingsOpen(true);
  }, [settingsRequest]);
  const openRename = () => {
    setName(active?.name ?? "");
    setError(null);
    setNameDialog("rename");
  };

  const submitName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const failure =
      nameDialog === "rename" && active ? await onRename(active, trimmed) : await onCreate(trimmed, preset);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setNameDialog(null);
  };

  const confirmDelete = async () => {
    if (!active || busy) return;
    setBusy(true);
    const failure = await onDelete(active);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setDeleteOpen(false);
  };

  return (
    <div
      data-testid="wants-list-switcher"
      className="bg-white dark:bg-gray-800 border-b border-gray-300 dark:border-gray-700"
    >
      <div className="container mx-auto px-4 flex items-center gap-2">
        <div
          role="tablist"
          aria-label="Your wants lists"
          className="flex items-stretch gap-1 overflow-x-auto min-w-0"
        >
          {lists.map((list) => {
            const selected = list.id === activeListId;
            return (
              <button
                key={list.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid="wants-list-tab"
                onClick={() => onSelect(list)}
                className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-base border-t-[3px] transition-colors ${FOCUS} ${
                  selected
                    ? "border-blue-600 dark:border-blue-400 text-gray-900 dark:text-gray-100 font-semibold"
                    : "border-transparent text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700"
                }`}
              >
                {selected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {list.visibility.level === "private" && (
                  <Lock
                    data-testid="wants-list-private-icon"
                    className="h-3.5 w-3.5 shrink-0"
                    role="img"
                    aria-label="Private list"
                  />
                )}
                <span>{list.name}</span>
                {list.kind === 'buylist' && (
                  <span className="rounded border border-gray-400 dark:border-gray-500 px-1 text-sm text-gray-700 dark:text-gray-300">
                    Buy list
                  </span>
                )}
                <span className="text-sm text-gray-600 dark:text-gray-300 tabular-nums">{list.itemCount}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-auto py-1">
          {active && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="wants-list-menu"
                  aria-label={`Options for ${active.name}`}
                  className={`h-9 w-9 p-0 text-gray-700 dark:text-gray-300 ${FOCUS}`}
                >
                  <MoreHorizontal className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={openRename} className="text-base">
                  <Pencil className="mr-2 h-4 w-4" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setSettingsOpen(true)} className="text-base">
                  <Settings className="mr-2 h-4 w-4" />
                  Settings
                </DropdownMenuItem>
                {/* Main is always in the menu, so only other lists can be pinned */}
                {onTogglePin && !active.isDefault && (
                  <DropdownMenuItem onSelect={() => onTogglePin(active)} className="text-base">
                    {active.pinnedInNav
                      ? <><PinOff className="mr-2 h-4 w-4" />Unpin from Wants menu</>
                      : <><Pin className="mr-2 h-4 w-4" />Pin to Wants menu</>}
                  </DropdownMenuItem>
                )}
                {!active.isDefault && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setError(null);
                      setDeleteOpen(true);
                    }}
                    className="text-base text-red-700 dark:text-red-400"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete list
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="outline"
            size="sm"
            data-testid="wants-new-list"
            aria-label="New list"
            onClick={openCreate}
            className={`h-9 text-base border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 ${FOCUS}`}
          >
            <Plus className="h-4 w-4 sm:mr-1" />
            {/* Label hidden on phones so the tabs get the room; the button keeps its name */}
            <span className="hidden sm:inline">New list</span>
          </Button>
        </div>
      </div>

      {/* Create / rename */}
      <Dialog open={nameDialog !== null} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submitName}>
            <DialogHeader>
              <DialogTitle>{nameDialog === "rename" ? "Rename list" : "New list"}</DialogTitle>
              <DialogDescription>
                {nameDialog === "rename"
                  ? "Links you have shared for this list keep working."
                  : "Keep a separate list for a deck or a cube, or a buy list with the prices you pay."}
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-2">
              <Label htmlFor="wants-list-name">List name</Label>
              <Input
                id="wants-list-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                autoFocus
                className="text-base"
              />
              {nameDialog === "create" && (
                <RadioGroup
                  value={preset}
                  onValueChange={(value) => setPreset(value as WantsListPresetKey)}
                  aria-label="Kind of list"
                  className="pt-2 space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <RadioGroupItem value="public" id="wants-preset-public" className="mt-1" />
                    <Label htmlFor="wants-preset-public" className="text-base font-normal cursor-pointer">
                      Wants list
                      <span className="block text-sm text-gray-600 dark:text-gray-300">
                        Cards you want to trade for. Public, and it counts for trade matching and who-wants.
                      </span>
                    </Label>
                  </div>
                  <div className="flex items-start gap-2">
                    <RadioGroupItem value="buyList" id="wants-preset-buylist" className="mt-1" />
                    <Label htmlFor="wants-preset-buylist" className="text-base font-normal cursor-pointer">
                      Buy list
                      <span className="block text-sm text-gray-600 dark:text-gray-300">
                        Cards you will pay for, each with your price. Public, but kept out of trade matching and
                        who-wants.
                      </span>
                    </Label>
                  </div>
                </RadioGroup>
              )}
              {error && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-400">
                  {error}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNameDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim() || busy}>
                {nameDialog === "rename" ? "Save" : "Create list"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Settings */}
      {active && (
        <WantsListSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          listName={active.name}
          kind={active.kind}
          visibility={active.visibility}
          onSave={(visibility) => onSaveSettings(active, visibility)}
        />
      )}

      {/* Delete */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{active?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {active && active.itemCount > 0
                ? `This removes the list and the ${active.itemCount} card${active.itemCount === 1 ? "" : "s"} on it. Cards on your other lists are not affected.`
                : "This removes the list. Cards on your other lists are not affected."}
              {error && (
                <span role="alert" className="block mt-2 text-red-700 dark:text-red-400">
                  {error}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // keep the dialog open until the delete finishes
                e.preventDefault();
                void confirmDelete();
              }}
              className="bg-red-700 hover:bg-red-800 text-white"
            >
              Delete list
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
