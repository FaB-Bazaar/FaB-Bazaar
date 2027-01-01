'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Layers, Loader2 } from 'lucide-react'
import type { PublicCombo } from '@/lib/combos/public-combo'
import { COMBO_WRITE_ROLLOUT } from '@/lib/combos/combo-rules'

const SHOWN = 4

/**
 * The combos a card is part of, inside the /tags card panel. Tags say what a
 * card does; combos show it being done in a real game. Combos where this card
 * is a key card come first. Reads the public library (/api/combos?card=).
 */
export function CardCombos({ cardUniqueId, cardName, isSignedIn, canWrite }: {
  cardUniqueId: string; cardName: string; isSignedIn: boolean
  /** May add combos (COMBO_WRITE_ROLLOUT; the API enforces it). */
  canWrite: boolean
}) {
  const [combos, setCombos] = useState<PublicCombo[] | null>(null)
  const [total, setTotal] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    setCombos(null); setFailed(false)
    fetch(`/api/combos?card=${encodeURIComponent(cardUniqueId)}&limit=24`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => {
        if (!alive) return
        const isKey = (c: PublicCombo) => c.cards.some((card) => card.cardUniqueId === cardUniqueId && card.isKey)
        const items = [...(j.data.items as PublicCombo[])].sort((a, b) => Number(isKey(b)) - Number(isKey(a)))
        setCombos(items); setTotal(j.data.total)
      })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [cardUniqueId])

  // Adding is admin-only for now; once open to everyone, a signed-out visitor is invited to sign in.
  const inviteSignIn = !isSignedIn && COMBO_WRITE_ROLLOUT === 'everyone'
  const addHref = canWrite ? '/combos/new' : `/auth/login?callbackUrl=${encodeURIComponent('/combos/new')}`

  return (
    <section aria-labelledby="card-combos-heading" data-testid="card-combos" className="mb-4 rounded-md border border-gray-200 dark:border-gray-700 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 id="card-combos-heading" className="text-sm font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
          <Layers className="h-4 w-4" aria-hidden /> Combos with this card
          {combos && total > 0 && <span className="font-normal text-gray-600 dark:text-gray-400">({total})</span>}
        </h3>
        {(canWrite || inviteSignIn) && (
          <Link href={addHref} className="text-sm underline text-gray-700 dark:text-gray-200 hover:text-gray-900 dark:hover:text-white">
            {canWrite ? 'Add a combo from one of your games' : 'Sign in to add a combo'}
          </Link>
        )}
      </div>

      {failed ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">Combos could not be loaded.</p>
      ) : combos === null ? (
        <p className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading combos…</p>
      ) : combos.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Nobody has saved a combo with {cardName} yet.
        </p>
      ) : (
        <>
          <ul className="space-y-1.5">
            {combos.slice(0, SHOWN).map((combo) => {
              const key = combo.cards.some((card) => card.cardUniqueId === cardUniqueId && card.isKey)
              return (
                <li key={combo.id} className="text-sm">
                  <Link href={`/combos/${combo.id}`} className="font-semibold underline hover:text-blue-600 dark:hover:text-blue-400">
                    {combo.title}
                  </Link>
                  {key && (
                    <span className="ml-1.5 px-1.5 py-px rounded-full text-[11px] font-semibold bg-orange-100 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200">
                      key card
                    </span>
                  )}
                  <span className="block text-xs text-gray-600 dark:text-gray-400">
                    {combo.snapshot.hero?.name}{combo.snapshot.opponent?.name ? ` vs ${combo.snapshot.opponent.name}` : ''}
                    {' · '}{combo.snapshot.steps.length} steps{combo.author ? ` · by ${combo.author}` : ''}
                  </span>
                </li>
              )
            })}
          </ul>
          {total > SHOWN && (
            <Link href={`/combos?card=${encodeURIComponent(cardUniqueId)}`} className="mt-2 inline-block text-sm underline">
              See all {total} combos
            </Link>
          )}
        </>
      )}
    </section>
  )
}
