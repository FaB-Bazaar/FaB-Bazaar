import Link from 'next/link';
import type { Metadata } from 'next';
import { comboService } from '@/lib/services';
import { toPublicCombo } from '@/lib/combos/public-combo';
import { COMBO_WRITE_ROLLOUT, canWriteCombos } from '@/lib/combos/combo-rules';
import { comboViewer } from './_viewer';
import { ComboTile } from './_components/ComboTile';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Combos | FaB Bazaar',
  description: 'Turns from real Flesh and Blood games, step by step. Look up a card to see the combos it is part of.',
};

const PAGE_SIZE = 24;

// The public combo library. Anyone can read it; who may add combos (from their
// own recorded games) follows COMBO_WRITE_ROLLOUT: admins only for now. Search matches a combo's title or any card
// it is filed under; ?card=<card id> (used by card pages) narrows to one card.
export default async function CombosPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
  };
  const q = one('q');
  const card = one('card');
  const hero = one('hero');
  const page = Math.max(parseInt(one('page') ?? '1', 10) || 1, 1);

  const [viewer, result] = await Promise.all([
    comboViewer(),
    comboService.listCombos({ q, cardUniqueId: card, heroId: hero, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
  ]);
  const canAdd = canWriteCombos(viewer);
  // Once adding is open to everyone, a signed-out visitor is invited to sign in.
  const inviteSignIn = !viewer && COMBO_WRITE_ROLLOUT === 'everyone';
  const items = result.success ? result.data.items.map((combo) => toPublicCombo(combo, null)) : [];
  const total = result.success ? result.data.total : 0;
  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  const pageHref = (target: number) => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (card) next.set('card', card);
    if (hero) next.set('hero', hero);
    if (target > 1) next.set('page', String(target));
    const query = next.toString();
    return query ? `/combos?${query}` : '/combos';
  };

  return (
    <main className="container mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold">Combos</h1>
          <p className="mt-1 text-gray-600 dark:text-gray-400 max-w-2xl">
            Turns from real games, step by step. Search for a card to see the combos it is part of.
          </p>
        </div>
        {(canAdd || inviteSignIn) && (
          <Link
            href={canAdd ? '/combos/new' : `/auth/login?callbackUrl=${encodeURIComponent('/combos/new')}`}
            className="inline-flex items-center rounded-md bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
          >
            {canAdd ? 'Add a combo' : 'Sign in to add a combo'}
          </Link>
        )}
      </div>

      <form action="/combos" method="get" role="search" className="mb-6 flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-[16rem]">
          <label htmlFor="combo-search" className="block text-sm font-medium mb-1">
            Search by card or title
          </label>
          <input
            id="combo-search"
            name="q"
            type="search"
            defaultValue={q ?? ''}
            placeholder="Hit the Gas"
            className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2"
          />
        </div>
        <button type="submit" className="rounded-md border border-gray-300 dark:border-gray-600 px-4 py-2 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-700">
          Search
        </button>
        {(q || card || hero) && (
          <Link href="/combos" className="px-2 py-2 text-sm underline">
            Clear
          </Link>
        )}
      </form>

      {!result.success && (
        <p role="alert" className="text-red-700 dark:text-red-400">Combos could not be loaded. Try again in a moment.</p>
      )}

      {result.success && items.length === 0 && (
        <p className="text-gray-600 dark:text-gray-400">
          {q || card || hero ? 'No combos match that yet.' : 'No combos yet. Be the first to add one.'}
        </p>
      )}

      {items.length > 0 && (
        <>
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-400" aria-live="polite">
            {total} {total === 1 ? 'combo' : 'combos'}
          </p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((combo) => <ComboTile key={combo.id} combo={combo} />)}
          </ul>
        </>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-4 text-sm">
          {page > 1 ? <Link href={pageHref(page - 1)} className="underline">Previous</Link> : <span className="text-gray-400">Previous</span>}
          <span>Page {page} of {pages}</span>
          {page < pages ? <Link href={pageHref(page + 1)} className="underline">Next</Link> : <span className="text-gray-400">Next</span>}
        </nav>
      )}
    </main>
  );
}
