// app/wants/[userId]/page.tsx — a person's wants, by user ID: every list the
// viewer may see, added up. (One list has its own address: /wants/list/[listId].)
"use client";

import { use } from "react";
import { SharedWantsView } from "@/components/wants/SharedWantsView";

export default function SharedWantsListPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = use(params);
  return <SharedWantsView userId={userId} />;
}
