// The event line on a tournament report: date · location · store. Renders
// nothing when the writer filled nothing in. No hooks — usable from the
// server-rendered article page.

import Link from 'next/link';
import { Calendar, MapPin, Store } from 'lucide-react';
import { eventInfoView } from '@/lib/articles/event-info';

export function ArticleEventInfo({ section }: { section: Record<string, unknown> }) {
  const view = eventInfoView(section);
  if (!view) return null;
  return (
    <div
      className="not-prose my-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
      data-testid="article-event-info"
    >
      {view.date && (
        <span className="flex items-center gap-1.5">
          <Calendar className="h-4 w-4 flex-none" aria-hidden />
          {view.date}
        </span>
      )}
      {view.location && (
        <span className="flex items-center gap-1.5">
          <MapPin className="h-4 w-4 flex-none" aria-hidden />
          {view.location}
        </span>
      )}
      {view.store && (
        <span className="flex items-center gap-1.5">
          <Store className="h-4 w-4 flex-none" aria-hidden />
          {view.store.href ? (
            <Link href={view.store.href} className="font-medium underline-offset-2 hover:underline">
              {view.store.name}
            </Link>
          ) : (
            view.store.name
          )}
        </span>
      )}
    </div>
  );
}
