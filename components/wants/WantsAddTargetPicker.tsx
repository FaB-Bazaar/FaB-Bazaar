// components/wants/WantsAddTargetPicker.tsx
"use client";

import React from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useWantsAddTarget } from "@/hooks/useWantsAddTarget";
import { cn } from "@/lib/utils";

/**
 * "Adding to: <list>" — which wants list add-to-wants actions on this page
 * land on. Renders NOTHING for someone with a single list (or signed out), so
 * it can sit next to any add button without getting in the way. The choice is
 * remembered and shared by every picker.
 */
export function WantsAddTargetPicker({ className }: { className?: string }) {
  const { lists, target, hasChoice, setTarget } = useWantsAddTarget();
  if (!hasChoice || !target) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-testid="wants-add-target"
          aria-label={`Adding to wants list: ${target.name}. Change list`}
          className={cn(
            "h-9 max-w-full justify-start gap-1 px-2 text-base font-normal text-gray-700 dark:text-gray-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400",
            className
          )}
        >
          <span className="shrink-0">Adding to:</span>
          <span className="font-semibold truncate">{target.name}</span>
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Add wants to</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={target.id} onValueChange={setTarget}>
          {lists.map((list) => (
            <DropdownMenuRadioItem key={list.id} value={list.id} className="text-base">
              <span className="truncate">{list.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
