import Link from 'next/link';
import type { PublicCombo } from '@/lib/combos/public-combo';

/** One combo in a list: title, matchup, and the cards it is filed under. */
export function ComboTile({ combo }: { combo: PublicCombo }) {
  const s = combo.snapshot;
  // Key cards first: they are what the combo is about.
  const cards = [...combo.cards].sort((a, b) => Number(b.isKey) - Number(a.isKey)).slice(0, 8);
  const more = combo.cards.length - cards.length;
  return (
    <li className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold leading-snug">
          <Link href={`/combos/${combo.id}`} className="hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 rounded">
            {combo.title}
          </Link>
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {s.hero?.name}
          {s.opponent?.name ? ` vs ${s.opponent.name}` : ''} · turn {s.turn}
          {s.damage?.dealt != null ? ` · ${s.damage.dealt} damage` : ''}
        </p>
      </div>
      <ul className="flex flex-wrap gap-1" aria-label="Cards in this combo">
        {cards.map((card) => (
          <li key={card.cardUniqueId}>
            {card.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={card.imageUrl}
                alt={card.name}
                title={card.name}
                loading="lazy"
                className={`w-10 h-14 rounded object-cover ${card.isKey ? 'ring-2 ring-orange-500' : ''}`}
              />
            ) : (
              <span className="flex w-10 h-14 items-center justify-center rounded bg-gray-200 dark:bg-gray-700 text-[9px] text-center leading-tight p-0.5">
                {card.name}
              </span>
            )}
          </li>
        ))}
        {more > 0 && <li className="self-center text-xs text-gray-600 dark:text-gray-400">+{more} more</li>}
      </ul>
      <p className="mt-auto text-xs text-gray-600 dark:text-gray-400">
        {combo.author ? `Added by ${combo.author}` : 'Added by a former member'}
      </p>
    </li>
  );
}
