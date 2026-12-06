// components/deck/editor/DeckMissingToWantsButton.tsx
"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ListPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { wantsClient } from "@/lib/client";
import { planDeckWantsList } from "@/lib/wants/deck-wants-list";
import { wantsListShareHref } from "@/lib/wants/active-list";
import { WANTS_LISTS_UPDATED_EVENT } from "@/lib/wants/new-list-request";

interface DeckMissingToWantsButtonProps {
  deckName: string;
  /** The deck's still-missing copies, one entry per printing (collector mode's tiles). */
  missing: Array<{ printingId: string; quantity: number }>;
}

/**
 * Collector mode: one click makes a wants list named after the deck holding
 * every missing card. If the user already has a list with that name it is
 * pointed at instead — never a second list, and nothing is added twice.
 */
export function DeckMissingToWantsButton({ deckName, missing }: DeckMissingToWantsButtonProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  if (missing.length === 0) return null;

  const viewAction = (listId: string) => (
    <ToastAction altText="View the wants list" onClick={() => router.push(wantsListShareHref({ id: listId }))}>
      View list
    </ToastAction>
  );

  const make = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const listsResult = await wantsClient.getWantsLists();
      if (!listsResult.success) throw new Error(listsResult.error || "Could not load your wants lists");

      const plan = planDeckWantsList(deckName, listsResult.data);
      if (plan.kind === "exists") {
        toast({
          title: "You already have a wants list for this deck",
          description: `"${plan.list.name}" was left as it is.`,
          duration: 10000,
          action: viewAction(plan.list.id),
        });
        return;
      }

      const created = await wantsClient.createWantsList({ name: plan.name });
      if (!created.success) throw new Error(created.error || "Could not create the wants list");

      const added = await wantsClient.bulkAddWants(
        missing.map((m) => ({
          printingId: m.printingId,
          quantity: m.quantity,
          priority: "medium" as const,
          wantsListId: created.data.id,
        }))
      );
      if (!added.success) throw new Error(added.error || "Could not add the cards");

      window.dispatchEvent(new Event(WANTS_LISTS_UPDATED_EVENT));
      toast({
        title: `Created the wants list "${created.data.name}"`,
        description: `${missing.length} missing card${missing.length === 1 ? "" : "s"} added.`,
        duration: 10000,
        action: viewAction(created.data.id),
      });
    } catch (err: any) {
      toast({ title: "Could not make the wants list", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-testid="deck-missing-to-wants-list"
      onClick={make}
      disabled={busy}
      title="Make a wants list named after this deck with every missing card"
      className="h-8 gap-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
    >
      <ListPlus className="h-4 w-4" aria-hidden="true" />
      {busy ? "Making list…" : "Wants list from missing"}
    </Button>
  );
}
