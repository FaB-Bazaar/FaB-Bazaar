// A tournament report's decklist when it is only a link to a list kept
// elsewhere (Fabrary). No hooks — usable from the server-rendered article page.

import { ExternalLink, ListChecks } from 'lucide-react';

export function ArticleDecklistLink({ url, label }: { url: string; label: string }) {
  return (
    <div className="not-prose my-4" data-testid="article-decklist-link">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-800 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
      >
        <ListChecks className="h-4 w-4 flex-none" aria-hidden />
        {label}
        <ExternalLink className="h-3.5 w-3.5 flex-none opacity-70" aria-hidden />
      </a>
    </div>
  );
}
