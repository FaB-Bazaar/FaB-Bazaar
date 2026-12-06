// components/wants/AcquireSelectedCardsSheet.tsx
// Acquire-selection UI for the owner wants page, split by viewport like the
// binder page's selection UX:
//  - AcquireSelectedCardsSheet — mobile bottom drawer (vaul), modeled on
//    components/binder/MobileSelectedCardsSheet.
//  - AcquireSelectedCardsPanel — desktop docked right rail, modeled on
//    components/binder/SelectedCardsSidebar. Non-modal so the grid stays
//    clickable while selecting multiple cards.
// Both share the same per-card row and binder-picker + acquire controls, plus
// "Move to list" for someone with more than one wants list.
"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerFooter } from "@/components/ui/drawer";
import { X, Plus, Minus, PackageCheck, ArrowRightLeft, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getCardImageUrl } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { bindersClient } from "@/lib/client";
import { acquireWantsItems, moveWantsItems } from "@/lib/client/wants-client";
import type { AcquiredCard } from "./MarkAcquiredDialog";

const AcquireSelectedCardItem = ({ card, onQuantityChange, onRemove }: any) => {
  return (
    <div className="p-2 mb-2 border rounded-lg flex items-start gap-3">
      <img
        src={getCardImageUrl(card)}
        alt={card.name}
        className="w-12 h-16 object-cover rounded"
      />
      <div className="flex-1 min-w-0">
        <div className="flex justify-between items-start">
          <h4 className="font-medium text-sm truncate pr-2">{card.printingDetails?.display_name || card.name}</h4>
          <Button variant="ghost" size="sm" onClick={onRemove} className="h-6 w-6 p-0 text-muted-foreground">
            <X className="h-3 w-3" />
          </Button>
        </div>
        <div className="flex items-center gap-2 mt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onQuantityChange(card.id, card.quantity - 1)}
            disabled={card.quantity <= 1}
            className="h-7 w-7 p-0"
          >
            <Minus className="h-4 w-4" />
          </Button>
          <span className="font-semibold w-8 text-center">{card.quantity}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onQuantityChange(card.id, card.quantity + 1)}
            disabled={card.quantity >= card.maxQuantity}
            className="h-7 w-7 p-0"
          >
            <Plus className="h-4 w-4" />
          </Button>
          <span className="text-xs text-muted-foreground">(of {card.maxQuantity})</span>
        </div>
      </div>
    </div>
  );
};

// Binder picker + green acquire button. Owns the binder list and the acquire
// request; both the sheet and the desktop panel render one of these.
const AcquireControls = ({
  selectedCards,
  onAcquireComplete,
  onDone,
}: {
  selectedCards: any[];
  onAcquireComplete: (acquiredCards: AcquiredCard[]) => void;
  /** Called after a successful acquire (sheet closes itself here). */
  onDone?: () => void;
}) => {
  const { toast } = useToast();
  const [binders, setBinders] = useState<any[]>([]);
  const [targetBinderId, setTargetBinderId] = useState("");
  const [acquiring, setAcquiring] = useState(false);

  useEffect(() => {
    const fetchBinders = async () => {
      const result = await bindersClient.getUserBinders();
      if (result.success) {
        const available = (result.data.binders || []).filter((b: any) => !b.archived);
        setBinders(available);
        setTargetBinderId((current) => current || available[0]?._id || "");
      }
    };
    fetchBinders();
  }, []);

  const handleAcquire = async () => {
    if (!targetBinderId) return;
    setAcquiring(true);
    try {
      const cards = selectedCards.map(card => ({
        printingId: String(card.id),
        quantity: card.quantity || 1,
        // Take the card off the list it was selected on
        ...(card.wantsListId ? { wantsListId: String(card.wantsListId) } : {}),
      }));
      const result = await acquireWantsItems(targetBinderId, cards);
      if (!result.success) throw new Error(result.error || "Failed to mark cards as acquired");

      const { summary, results } = result.data;
      if (summary.successful > 0) {
        const binderName = binders.find(b => b._id === targetBinderId)?.name || "binder";
        toast({
          title: "Cards Acquired",
          description: `Added ${summary.totalQuantityAcquired} cards to ${binderName}`,
        });
        const acquiredCards: AcquiredCard[] = results
          .filter((r) => r.success)
          .map((r) => ({ printingId: r.printingId, quantity: r.quantity, remainingWanted: r.remainingWanted }));
        onAcquireComplete(acquiredCards);
        onDone?.();
      }
      if (summary.failed > 0) {
        const failed = results.filter((r) => !r.success);
        toast({
          title: `${summary.failed} Cards Failed`,
          description: failed[0]?.error || "Unknown error",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      toast({ title: "Failed to Mark as Acquired", description: err.message, variant: "destructive" });
    } finally {
      setAcquiring(false);
    }
  };

  return (
    <>
      {binders.length > 0 && (
        <Select value={targetBinderId} onValueChange={setTargetBinderId}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue placeholder="Select destination binder…" />
          </SelectTrigger>
          <SelectContent>
            {binders.map(b => (
              <SelectItem key={b._id} value={b._id}>{b.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button
        onClick={handleAcquire}
        disabled={acquiring || !targetBinderId || binders.length === 0 || selectedCards.length === 0}
        className="w-full flex items-center gap-2 bg-green-700 hover:bg-green-800 dark:bg-green-600 dark:hover:bg-green-500 text-white"
      >
        {acquiring
          ? <><div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />Adding…</>
          : <><PackageCheck className="h-4 w-4" />Mark as Acquired</>
        }
      </Button>
    </>
  );
};

/** Moving the selected cards to another of the owner's wants lists. */
export interface WantsMoveProps {
  /** The list the cards are on now. */
  fromListId?: string | null;
  /** The owner's OTHER lists. Empty or omitted = no move control. */
  moveTargets?: Array<{ id: string; name: string }>;
  /** Called with the printing ids that left this list, and where they went. */
  onMoveComplete?: (printingIds: string[], target: { id: string; name: string }) => void;
}

// "Move to list": the selected cards leave this list for another, whole (all
// copies — the per-card stepper above is only for marking as acquired). A
// card already on the target list is merged there. Renders nothing for
// someone with a single list.
const MoveToListControl = ({
  selectedCards,
  fromListId,
  moveTargets = [],
  onMoveComplete,
  onDone,
}: WantsMoveProps & { selectedCards: any[]; onDone?: () => void }) => {
  const { toast } = useToast();
  const [moving, setMoving] = useState(false);

  if (!fromListId || moveTargets.length === 0) return null;

  const moveTo = async (target: { id: string; name: string }) => {
    const printingIds = selectedCards.map((card) => String(card.id));
    if (printingIds.length === 0 || moving) return;
    setMoving(true);
    try {
      const result = await moveWantsItems(fromListId, target.id, printingIds);
      if (!result.success) throw new Error(result.error || "Could not move the cards");
      const moved = result.data?.moved ?? printingIds.length;
      toast({ title: `Moved ${moved} card${moved === 1 ? "" : "s"} to ${target.name}` });
      onMoveComplete?.(printingIds, target);
      onDone?.();
    } catch (err: any) {
      toast({ title: "Could not move the cards", description: err.message, variant: "destructive" });
    } finally {
      setMoving(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          data-testid="wants-move-to-list"
          disabled={moving || selectedCards.length === 0}
          className="w-full flex items-center gap-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <ArrowRightLeft className="h-4 w-4" />
          {moving ? "Moving…" : "Move to list"}
          <ChevronDown className="h-4 w-4 ml-auto" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Move the selected cards to</DropdownMenuLabel>
        {moveTargets.map((target) => (
          <DropdownMenuItem key={target.id} onSelect={() => moveTo(target)} className="text-base">
            <span className="truncate">{target.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

interface AcquireSelectedCardsSheetProps extends WantsMoveProps {
  selectedCards: any[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onQuantityChange: (cardId: string, newQuantity: number) => void;
  onRemoveSelected: (index: number) => void;
  onClearSelected: () => void;
  onAcquireComplete: (acquiredCards: AcquiredCard[]) => void;
}

export const AcquireSelectedCardsSheet = ({
  selectedCards,
  isOpen,
  onOpenChange,
  onQuantityChange,
  onRemoveSelected,
  onClearSelected,
  onAcquireComplete,
  fromListId,
  moveTargets,
  onMoveComplete,
}: AcquireSelectedCardsSheetProps) => {
  const totalCards = selectedCards.reduce((sum: number, card: any) => sum + (card.quantity || 1), 0);

  return (
    <Drawer open={isOpen} onOpenChange={onOpenChange}>
      <DrawerContent>
        <div className="mx-auto w-full max-w-sm">
          <DrawerHeader>
            <DrawerTitle className="flex items-center gap-2">
              <PackageCheck className="h-5 w-5" />
              Acquired Cards
            </DrawerTitle>
            <div className="text-sm text-muted-foreground">
              {totalCards} {totalCards === 1 ? "card" : "cards"} selected
            </div>
          </DrawerHeader>

          <div className="p-4 max-h-[50vh] overflow-y-auto">
            {selectedCards.map((card: any, index: number) => (
              <AcquireSelectedCardItem
                key={card.id}
                card={card}
                onQuantityChange={onQuantityChange}
                onRemove={() => onRemoveSelected(index)}
              />
            ))}
          </div>

          <DrawerFooter className="pt-2 space-y-2">
            <AcquireControls
              selectedCards={selectedCards}
              onAcquireComplete={onAcquireComplete}
              onDone={() => onOpenChange(false)}
            />
            <MoveToListControl
              selectedCards={selectedCards}
              fromListId={fromListId}
              moveTargets={moveTargets}
              onMoveComplete={onMoveComplete}
              onDone={() => onOpenChange(false)}
            />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => { onClearSelected(); onOpenChange(false); }}>
                Clear All
              </Button>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          </DrawerFooter>
        </div>
      </DrawerContent>
    </Drawer>
  );
};

interface AcquireSelectedCardsPanelProps extends WantsMoveProps {
  selectedCards: any[];
  onQuantityChange: (cardId: string, newQuantity: number) => void;
  onRemoveSelected: (index: number) => void;
  onClearSelected: () => void;
  onAcquireComplete: (acquiredCards: AcquiredCard[]) => void;
}

// Desktop docked right rail — non-modal, so the wants grid stays clickable
// while the user keeps selecting cards. Hidden entirely when nothing is
// selected; clearing the selection is the only "close".
export const AcquireSelectedCardsPanel = ({
  selectedCards,
  onQuantityChange,
  onRemoveSelected,
  onClearSelected,
  onAcquireComplete,
  fromListId,
  moveTargets,
  onMoveComplete,
}: AcquireSelectedCardsPanelProps) => {
  if (selectedCards.length === 0) return null;

  const totalCards = selectedCards.reduce((sum: number, card: any) => sum + (card.quantity || 1), 0);

  return (
    <aside
      data-testid="acquire-desktop-panel"
      aria-label="Selected cards to mark as acquired"
      className="fixed top-16 right-0 bottom-0 w-72 z-40 bg-white dark:bg-gray-800 border-l border-gray-300 dark:border-gray-600 shadow-xl flex flex-col"
    >
      <div className="p-4 border-b border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50">
        <h2 className="text-lg font-bold flex items-center gap-2 text-gray-900 dark:text-gray-100">
          <PackageCheck className="h-5 w-5 text-green-700 dark:text-green-400" />
          <Badge className="bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-200 border-green-200 dark:border-green-700">
            {selectedCards.length}
          </Badge>
          Acquired Cards
        </h2>
        <div className="text-sm text-gray-600 dark:text-gray-300 mt-1">
          {totalCards} {totalCards === 1 ? "card" : "cards"} selected
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {selectedCards.map((card: any, index: number) => (
          <AcquireSelectedCardItem
            key={card.id}
            card={card}
            onQuantityChange={onQuantityChange}
            onRemove={() => onRemoveSelected(index)}
          />
        ))}
      </div>

      <div className="p-4 border-t border-gray-300 dark:border-gray-600 space-y-2">
        <AcquireControls
          selectedCards={selectedCards}
          onAcquireComplete={onAcquireComplete}
        />
        <MoveToListControl
          selectedCards={selectedCards}
          fromListId={fromListId}
          moveTargets={moveTargets}
          onMoveComplete={onMoveComplete}
        />
        <Button variant="outline" className="w-full" onClick={onClearSelected}>
          Clear All
        </Button>
      </div>
    </aside>
  );
};
