'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Link2, Loader2, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import CardSearchDialog from '@/components/dialogs/cards/card-search-dialog'
import { RATINGS, type Rating } from '@/lib/card-groups/group-rules'
import type { PublicCardGroup } from '@/lib/card-groups/public-group'
import type { PublicSynergy, PublicSynergyForIngredient } from '@/lib/card-groups/public-synergy'

const RATING_STYLE: Record<Rating, string> = {
  great: 'bg-green-100 text-green-800 dark:bg-green-900/60 dark:text-green-200',
  fine: 'bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200',
  playable: 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
}

export function RatingBadge({ rating }: { rating: Rating }) {
  return <span className={cn('px-1.5 py-px rounded-full text-[11px] font-semibold', RATING_STYLE[rating])}>{rating}</span>
}

function Thumb({ card, onOpenCard }: {
  card: { name: string; imageUrl: string | null; printingId: string | null }; onOpenCard: (printingId: string) => void
}) {
  return (
    <button
      type="button"
      disabled={!card.printingId}
      onClick={() => card.printingId && onOpenCard(card.printingId)}
      title={card.name}
      aria-label={`Open ${card.name}`}
      className="block rounded focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:outline-none hover:ring-2 hover:ring-blue-400"
    >
      {card.imageUrl ? (
        <Image src={card.imageUrl} alt="" width={48} height={67} className="w-12 h-[67px] rounded object-cover" />
      ) : (
        <span className="flex w-12 h-[67px] items-center justify-center rounded bg-gray-200 dark:bg-gray-700 p-0.5 text-center text-[9px] leading-tight">{card.name}</span>
      )}
    </button>
  )
}

interface DraftIngredient { key: string; kind: 'card' | 'group'; id: string; label: string; rating: Rating; reason: string }

/**
 * "Works with" in the /tags card panel: the synergies this card is the key
 * card of (its ingredients, rated, with the reason), and the synergies it is
 * an ingredient in. Someone allowed to write can record a new one for this card.
 */
export function WorksWith({ cardUniqueId, cardName, canWrite, onOpenCard }: {
  cardUniqueId: string; cardName: string
  /** May record synergies (COMBO_WRITE_ROLLOUT; the API enforces it). */
  canWrite: boolean
  onOpenCard: (printingId: string) => void
}) {
  const [data, setData] = useState<{ asKey: PublicSynergy[]; asIngredient: PublicSynergyForIngredient[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [adding, setAdding] = useState(false)

  const load = useCallback(() => {
    let alive = true
    setFailed(false)
    fetch(`/api/synergies?card=${encodeURIComponent(cardUniqueId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { if (alive) setData(j.data) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [cardUniqueId])
  useEffect(() => { setData(null); return load() }, [load])

  const empty = data && data.asKey.length === 0 && data.asIngredient.length === 0

  return (
    <section aria-labelledby="works-with-heading" data-testid="works-with" className="mb-4 rounded-md border border-gray-200 dark:border-gray-700 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 id="works-with-heading" className="text-sm font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
          <Link2 className="h-4 w-4" aria-hidden /> Works with
        </h3>
        {canWrite && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-sm underline text-gray-700 dark:text-gray-200">
            <Plus className="h-3.5 w-3.5" aria-hidden /> Add what {cardName} works with
          </button>
        )}
      </div>

      {failed ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">This could not be loaded.</p>
      ) : data === null ? (
        <p className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : empty && !adding ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">Nobody has written down what {cardName} works with yet.</p>
      ) : (
        <div className="space-y-4">
          {data.asKey.map((synergy) => (
            <article key={synergy.id} data-testid="synergy">
              <p className="text-sm font-semibold">{synergy.title}</p>
              {synergy.keyGroup && (
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  True of every card in <span className="font-semibold">{synergy.keyGroup.name}</span> ({synergy.keyGroup.total} cards)
                </p>
              )}
              {synergy.reason && <p className="text-sm text-gray-700 dark:text-gray-300">{synergy.reason}</p>}
              {synergy.requirement && (
                <p className="text-sm text-gray-700 dark:text-gray-300"><span className="font-semibold">Needs:</span> {synergy.requirement}</p>
              )}
              <ul className="mt-2 space-y-2">
                {synergy.ingredients.map((ing) => (
                  <li key={ing.id} className="text-sm">
                    <p>
                      <RatingBadge rating={ing.rating} />{' '}
                      <span className="font-medium">{ing.kind === 'group' ? ing.group?.name ?? 'A removed card group' : ing.card?.name}</span>
                      {ing.kind === 'group' && ing.group && <span className="text-gray-600 dark:text-gray-400"> · {ing.group.total} cards</span>}
                      {ing.reason && <span className="text-gray-600 dark:text-gray-400"> · {ing.reason}</span>}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {ing.kind === 'card' && ing.card && <Thumb card={ing.card} onOpenCard={onOpenCard} />}
                      {ing.kind === 'group' && ing.group?.members.slice(0, 10).map((m) => <Thumb key={m.cardUniqueId} card={m} onOpenCard={onOpenCard} />)}
                    </div>
                  </li>
                ))}
              </ul>
              {synergy.examples.length > 0 && (
                <p className="mt-2 text-sm">
                  <span className="font-semibold">Seen in a game:</span>{' '}
                  {synergy.examples.map((ex, i) => (
                    <span key={ex.id}>{i > 0 && ', '}<Link href={`/combos/${ex.id}`} className="underline">{ex.title}</Link></span>
                  ))}
                </p>
              )}
              <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{synergy.author ? `by ${synergy.author}` : 'by a former member'}</p>
            </article>
          ))}

          {data.asIngredient.length > 0 && (
            <ul className="space-y-1.5" aria-label={`Cards ${cardName} sets up`}>
              {data.asIngredient.map((entry) => {
                // The other side is one card, or a whole group (shown by its first card).
                const face = entry.synergy.keyCard ?? entry.synergy.keyGroup?.members[0] ?? null
                const keyName = entry.synergy.keyCard?.name ?? (entry.synergy.keyGroup ? `any of the ${entry.synergy.keyGroup.name}` : 'a removed card group')
                return (
                <li key={entry.synergy.id} className="text-sm flex items-start gap-2">
                  {face && <Thumb card={face} onOpenCard={onOpenCard} />}
                  <span>
                    <RatingBadge rating={entry.rating} /> with <span className="font-semibold">{keyName}</span>
                    {entry.viaGroup && <span className="text-gray-600 dark:text-gray-400"> · as one of the {entry.viaGroup.name}</span>}
                    <span className="block text-gray-700 dark:text-gray-300">{entry.cardNote || entry.reason || entry.synergy.reason}</span>
                  </span>
                </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {adding && (
        <AddSynergyForm
          cardUniqueId={cardUniqueId}
          cardName={cardName}
          onCancel={() => setAdding(false)}
          onSaved={() => { setAdding(false); load() }}
        />
      )}
    </section>
  )
}

function AddSynergyForm({ cardUniqueId, cardName, onCancel, onSaved }: {
  cardUniqueId: string; cardName: string; onCancel: () => void; onSaved: () => void
}) {
  const uid = useId()
  const [title, setTitle] = useState('')
  const [reason, setReason] = useState('')
  const [requirement, setRequirement] = useState('')
  const [ingredients, setIngredients] = useState<DraftIngredient[]>([])
  const [groups, setGroups] = useState<PublicCardGroup[]>([])
  const [groupChoice, setGroupChoice] = useState('')
  // '' = about this one card; otherwise the id of a group this card is in ("any Hyper Driver").
  const [keyGroupId, setKeyGroupId] = useState('')
  const [ownGroups, setOwnGroups] = useState<PublicCardGroup[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/card-groups').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.success) setGroups(j.data) }).catch(() => {})
    fetch(`/api/card-groups?card=${encodeURIComponent(cardUniqueId)}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.success) setOwnGroups(j.data) }).catch(() => {})
  }, [cardUniqueId])

  const add = (ing: Omit<DraftIngredient, 'key' | 'rating' | 'reason'>) =>
    setIngredients((prev) => prev.some((p) => p.kind === ing.kind && p.id === ing.id) ? prev : [...prev, { ...ing, key: `${ing.kind}:${ing.id}`, rating: 'great', reason: '' }])
  const patch = (key: string, changes: Partial<DraftIngredient>) =>
    setIngredients((prev) => prev.map((p) => (p.key === key ? { ...p, ...changes } : p)))

  const addCard = (selection: any) => {
    setSearchOpen(false)
    const printing = selection?.printing ?? {}
    const id = printing.card_unique_id ?? selection?.card?.card_unique_id
    if (!id) { setError('That card could not be added'); return }
    if (id === cardUniqueId) { setError(`${cardName} cannot be its own ingredient`); return }
    add({ kind: 'card', id, label: printing.display_name || selection?.card?.display_name || selection?.card?.name || 'Card' })
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true); setError(null)
    try {
      const res = await fetch('/api/synergies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(keyGroupId ? { keyGroupId } : { keyCardUniqueId: cardUniqueId }), title, reason, requirement,
          ingredients: ingredients.map((i) => ({ [i.kind === 'card' ? 'cardUniqueId' : 'groupId']: i.id, rating: i.rating, reason: i.reason })),
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not save this')
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this')
      setSaving(false)
    }
  }

  const input = 'w-full px-3 py-2 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm'

  return (
    <form onSubmit={save} data-testid="add-synergy" className="mt-3 space-y-3 border-t border-gray-200 dark:border-gray-700 pt-3">
      {ownGroups.length > 0 && (
        <div>
          <label htmlFor={`${uid}-key`} className="block text-sm font-medium mb-1">This is true of</label>
          <select id={`${uid}-key`} value={keyGroupId} onChange={(e) => setKeyGroupId(e.target.value)} className={input}>
            <option value="">{cardName} only</option>
            {ownGroups.map((g) => <option key={g.id} value={g.id}>Every card in {g.name} ({g.total})</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor={`${uid}-title`} className="block text-sm font-medium mb-1">Name it</label>
        <input id={`${uid}-title`} className={input} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder={`${cardName} off a stack of boosts`} />
      </div>
      <div>
        <label htmlFor={`${uid}-reason`} className="block text-sm font-medium mb-1">Why it works</label>
        <input id={`${uid}-reason`} className={input} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
      </div>
      <div>
        <label htmlFor={`${uid}-needs`} className="block text-sm font-medium mb-1">What it needs (optional)</label>
        <input id={`${uid}-needs`} className={input} value={requirement} onChange={(e) => setRequirement(e.target.value)} maxLength={1000} placeholder="3 boosts before it is fairly reliable; 2 is not" />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Works with</legend>
        {ingredients.map((ing) => (
          <div key={ing.key} className="flex flex-wrap items-center gap-2 rounded-md border border-gray-200 dark:border-gray-700 p-2">
            <span className="text-sm font-medium min-w-[8rem]">{ing.label}{ing.kind === 'group' ? ' (group)' : ''}</span>
            <label className="text-sm flex items-center gap-1">
              <span className="sr-only">Rating for {ing.label}</span>
              <select value={ing.rating} onChange={(e) => patch(ing.key, { rating: e.target.value as Rating })} className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm">
                {RATINGS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <input
              aria-label={`Why ${ing.label}`} value={ing.reason} onChange={(e) => patch(ing.key, { reason: e.target.value })} maxLength={300}
              placeholder="Why" className="flex-1 min-w-[10rem] px-2 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm"
            />
            <button type="button" aria-label={`Remove ${ing.label}`} onClick={() => setIngredients((prev) => prev.filter((p) => p.key !== ing.key))} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setSearchOpen(true)} className="px-3 py-1.5 rounded-md text-sm border border-gray-300 dark:border-gray-600">Add a card</button>
          <label className="text-sm flex items-center gap-1.5">
            <span>or a card group</span>
            <select
              value={groupChoice}
              onChange={(e) => {
                const group = groups.find((g) => g.id === e.target.value)
                if (group) add({ kind: 'group', id: group.id, label: group.name })
                setGroupChoice('')
              }}
              className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
            >
              <option value="">{groups.length ? 'Choose…' : 'No groups saved yet'}</option>
              {groups.filter((g) => g.id !== keyGroupId).map((g) => <option key={g.id} value={g.id}>{g.name} ({g.total})</option>)}
            </select>
          </label>
        </div>
      </fieldset>

      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving || !title.trim()} className="px-3 py-1.5 rounded-md text-sm font-semibold bg-blue-600 text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onCancel} disabled={saving} className="px-3 py-1.5 rounded-md text-sm">Cancel</button>
      </div>
      <CardSearchDialog open={searchOpen} onOpenChange={setSearchOpen} onSelectCard={addCard} />
    </form>
  )
}
