// app/wants/page.tsx — the signed-in user's Main wants list.
// Every list (Main included) also has its own address: /wants/list/[listId].
"use client";

import { OwnerWantsView } from "@/components/wants/OwnerWantsView";

export default function WantsPage() {
  return <OwnerWantsView />;
}
