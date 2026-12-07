// hooks/useWantsAddTarget.ts
//
// The wants list an "add to wants" action lands on: the one the signed-in user
// last picked in the "Adding to" picker, else Main (rules: lib/wants/add-target).
//
//   const { targetListId, addedMessage } = useWantsAddTarget()
//   await wantsClient.addWantsItem(printingId, 1, 'medium', targetListId)
//   toast({ title: addedMessage })
"use client";

import { useContext, useEffect, useState } from "react";
import { AuthContext } from "@/contexts/AuthContext";
import {
  addedToWantsMessage,
  readStoredAddTarget,
  resolveAddTarget,
  storeAddTarget,
  WANTS_ADD_TARGET_EVENT,
} from "@/lib/wants/add-target";
import { WANTS_LISTS_UPDATED_EVENT } from "@/lib/wants/new-list-request";
import { loadWantsLists as loadLists, type WantsAddTargetList } from "@/lib/wants/add-target-client";

export type { WantsAddTargetList };

export function useWantsAddTarget() {
  // Read the context directly (not useAuth, which throws without a provider):
  // the picker sits inside shared components that are also rendered in
  // isolation, where "no provider" simply means signed out.
  const user = useContext(AuthContext)?.user ?? null;
  const [lists, setLists] = useState<WantsAddTargetList[]>([]);
  const [storedId, setStoredId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setLists([]);
      return;
    }
    let cancelled = false;
    const apply = (force = false) =>
      loadLists(force).then((loaded) => {
        if (!cancelled) setLists(loaded);
      });
    const refresh = () => apply(true);
    const syncChoice = () => setStoredId(readStoredAddTarget());

    syncChoice();
    apply();
    window.addEventListener(WANTS_LISTS_UPDATED_EVENT, refresh);
    window.addEventListener(WANTS_ADD_TARGET_EVENT, syncChoice);
    return () => {
      cancelled = true;
      window.removeEventListener(WANTS_LISTS_UPDATED_EVENT, refresh);
      window.removeEventListener(WANTS_ADD_TARGET_EVENT, syncChoice);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per signed-in user
  }, [(user as { id?: string } | null)?.id]);

  const target = resolveAddTarget(lists, storedId);

  return {
    lists,
    target,
    /** Pass to the add call. Undefined for Main (or before the lists load): the server's default. */
    targetListId: target && !target.isDefault ? target.id : undefined,
    /** Only someone with more than one list is offered a choice. */
    hasChoice: lists.length > 1,
    /** "Added to <list>" — or the plain wording for someone with one list. */
    addedMessage: addedToWantsMessage(target, lists.length),
    /** For bulk adds: the list's name when there is a choice, else undefined (keep the surface's own wording). */
    targetName: lists.length > 1 && target ? target.name : undefined,
    setTarget: storeAddTarget,
  };
}
