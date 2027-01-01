import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { comboService } from '@/lib/services';
import { toPublicCombo } from '@/lib/combos/public-combo';
import { canWriteCombos } from '@/lib/combos/combo-rules';
import { comboTurnBlockAttrs } from '@/lib/articles/combo-turn';
import { createSafeInnerHTML } from '@/lib/sanitize-html';
import { DeleteComboButton } from '../_components/DeleteComboButton';
import { comboViewer } from '../_viewer';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ comboId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { comboId } = await params;
  const result = await comboService.getCombo(comboId);
  if (!result.success || !result.data) return { title: 'Combo not found | FaB Bazaar' };
  const s = result.data.snapshot;
  return {
    title: `${result.data.title} | Combos | FaB Bazaar`,
    description: result.data.description
      ?? `${s.hero?.name} vs ${s.opponent?.name}, turn ${s.turn}: a combo played step by step.`,
  };
}

// One combo: the replayed turn, the author's notes and the cards it is filed
// under. Public. The author sees Edit; only an admin sees Delete.
export default async function ComboPage({ params }: Props) {
  const { comboId } = await params;
  const [viewer, result] = await Promise.all([comboViewer(), comboService.getCombo(comboId)]);
  if (!result.success || !result.data) notFound();

  const combo = toPublicCombo(result.data, viewer);
  const keyCards = combo.cards.filter((card) => card.isKey);
  const otherCards = combo.cards.filter((card) => !card.isKey);

  const cardList = (cards: typeof combo.cards) => (
    <ul className="flex flex-wrap gap-3">
      {cards.map((card) => {
        const face = card.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.imageUrl} alt={card.name} loading="lazy" className="w-24 rounded-md" />
        ) : (
          <span className="flex w-24 aspect-[63/88] items-center justify-center rounded-md bg-gray-200 dark:bg-gray-700 p-1 text-center text-xs">
            {card.name}
          </span>
        );
        return (
          <li key={card.cardUniqueId} className="w-24">
            {card.printingId ? <Link href={`/printing/${card.printingId}`} title={card.name}>{face}</Link> : face}
            <Link href={`/combos?card=${encodeURIComponent(card.cardUniqueId)}`} className="mt-1 block text-xs underline">
              More with this card
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <main className="container mx-auto max-w-4xl px-4 py-8">
      <p className="mb-4 text-sm">
        <Link href="/combos" className="underline">All combos</Link>
      </p>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">{combo.title}</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {combo.author ? `Added by ${combo.author}` : 'Added by a former member'}
            {combo.snapshot.deckName ? ` · ${combo.snapshot.deckName}` : ''}
          </p>
        </div>
        {(combo.canEdit || combo.canDelete) && (
          <div className="flex flex-wrap items-center gap-2">
            {combo.canEdit && canWriteCombos(viewer) && (
              <Link href={`/combos/${combo.id}/edit`} className="rounded-md border border-gray-300 dark:border-gray-600 px-3 py-1.5 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-700">
                Edit
              </Link>
            )}
            {combo.canDelete && <DeleteComboButton comboId={combo.id} />}
          </div>
        )}
      </div>

      {combo.description && <p className="mt-4 whitespace-pre-line">{combo.description}</p>}

      <div
        className="not-prose mt-6"
        dangerouslySetInnerHTML={createSafeInnerHTML('fab-combo-turn', comboTurnBlockAttrs({
          snapshot: combo.snapshot,
          captions: combo.captions,
          printings: combo.printings ?? undefined,
          stepCards: combo.stepCards ?? undefined,
        }))}
      />

      {keyCards.length > 0 && (
        <section className="mt-8" aria-labelledby="key-cards">
          <h2 id="key-cards" className="mb-3 text-xl font-semibold">Key cards</h2>
          {cardList(keyCards)}
        </section>
      )}
      {otherCards.length > 0 && (
        <section className="mt-8" aria-labelledby="other-cards">
          <h2 id="other-cards" className="mb-3 text-xl font-semibold">{keyCards.length > 0 ? 'Also played' : 'Cards in this combo'}</h2>
          {cardList(otherCards)}
        </section>
      )}
    </main>
  );
}
