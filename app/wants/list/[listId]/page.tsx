// app/wants/list/[listId]/page.tsx
//
// ONE address per wants list, like /binder/[binderId]: who is looking decides
// what it shows.
//   - the list's owner  -> the editable view
//   - anyone else       -> the read-only shared view (public / unlisted lists)
//   - a private list    -> a "this list is private" screen
"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Lock, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OwnerWantsView } from "@/components/wants/OwnerWantsView";
import { SharedWantsView } from "@/components/wants/SharedWantsView";

type Resolved =
  | { state: "loading" }
  | { state: "owner" }
  | { state: "visitor"; ownerId: string; listName: string }
  | { state: "private" }
  | { state: "missing" };

export default function WantsListPage({ params }: { params: Promise<{ listId: string }> }) {
  const { listId } = use(params);
  const [resolved, setResolved] = useState<Resolved>({ state: "loading" });

  useEffect(() => {
    let cancelled = false;
    setResolved({ state: "loading" });

    (async () => {
      try {
        const res = await fetch(`/api/wants/lists/${encodeURIComponent(listId)}`);
        const json = await res.json().catch(() => null);
        if (cancelled) return;

        if (res.status === 403) return setResolved({ state: "private" });
        if (!res.ok || !json?.data?.list) return setResolved({ state: "missing" });

        const { list, isOwner } = json.data;
        setResolved(isOwner ? { state: "owner" } : { state: "visitor", ownerId: list.userId, listName: list.name });
      } catch {
        if (!cancelled) setResolved({ state: "missing" });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [listId]);

  if (resolved.state === "loading") {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin h-8 w-8 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-300">Loading wants list...</p>
        </div>
      </div>
    );
  }

  if (resolved.state === "owner") return <OwnerWantsView listId={listId} />;

  if (resolved.state === "visitor") {
    return <SharedWantsView userId={resolved.ownerId} listId={listId} listName={resolved.listName} />;
  }

  const isPrivate = resolved.state === "private";
  const Icon = isPrivate ? Lock : SearchX;
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
      <div
        data-testid={isPrivate ? "wants-list-private" : "wants-list-missing"}
        className="text-center p-8 bg-white dark:bg-gray-800 rounded-lg border border-gray-300 dark:border-gray-700 max-w-md mx-4"
      >
        <Icon className="w-10 h-10 mx-auto mb-4 text-gray-600 dark:text-gray-300" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
          {isPrivate ? "This wants list is private" : "Wants list not found"}
        </h1>
        <p className="text-base text-gray-600 dark:text-gray-300 mb-6">
          {isPrivate
            ? "To view it, ask its owner to set it to Public or Unlisted. If it's yours, sign in."
            : "It may have been deleted, or the link is incomplete."}
        </p>
        <div className="flex items-center justify-center gap-3">
          {isPrivate && (
            <Button asChild>
              <Link href={`/auth/login?callbackUrl=${encodeURIComponent(`/wants/list/${listId}`)}`}>Sign in</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link href="/">Go to the home page</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
