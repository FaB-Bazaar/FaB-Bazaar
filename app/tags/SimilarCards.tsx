'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { Copy, Loader2 } from 'lucide-react'
import type { PublicCardGroup } from '@/lib/card-groups/public-group'
import { RATINGS, type Rating } from '@/lib/card-groups/group-rules'
import { RatingBadge } from './WorksWith'

const SHOWN = 10

/**
 * "Similar cards" in the /tags card panel: the card groups this card belongs
 * to (a group is a saved /tags search, e.g. "boost, attack, cost 1 or less,
 * 4+ power"), each with its other cards. Picking one opens that card.
 */
export function SimilarCards({ cardUniqueId, cardName, canWrite, onOpenCard }: {
  cardUniqueId: string; cardName: string
  /** May save card groups (COMBO_WRITE_ROLLOUT; the API enforces it). */
  canWrite: boolean
  onOpenCard: (printingId: string) => void
}) {
  const [groups, setGroups] = useState<PublicCardGroup[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<string | null>(null) // group id
  const [editError, setEditError] = useState<string | null>(null)

  // A hand edit to one card of a group the viewer may edit: remove it, put it back, or rate it.
  const editCard = async (groupId: string, memberId: string, changes: { excluded?: boolean; rating?: Rating | null }) => {
    setEditError(null)
    try {
      const res = await fetch(`/api/card-groups/${encodeURIComponent(groupId)}/cards/${encodeURIComponent(memberId)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not change the group')
      setGroups((prev) => prev?.map((g) => (g.id === groupId ? (body.data as PublicCardGroup) : g)) ?? prev)
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'Could not change the group')
    }
  }

  useEffect(() => {
    let alive = true
    setGroups(null); setFailed(false)
    fetch(`/api/card-groups?card=${encodeURIComponent(cardUniqueId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { if (alive) setGroups(j.data as PublicCardGroup[]) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [cardUniqueId])

  return (
    <section aria-labelledby="similar-cards-heading" data-testid="similar-cards" className="mb-4 rounded-md border border-gray-200 dark:border-gray-700 p-3">
      <h3 id="similar-cards-heading" className="text-sm font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5 mb-2">
        <Copy className="h-4 w-4" aria-hidden /> Similar cards
      </h3>

      {failed ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">Similar cards could not be loaded.</p>
      ) : groups === null ? (
        <p className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : groups.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">
          No card group includes {cardName} yet.
          {canWrite && <> Filter this page down to the cards that do the same job, then choose &ldquo;Save as a card group&rdquo;.</>}
        </p>
      ) : (
        <ul className="space-y-3">
          {groups.map((group) => {
            const others = group.members.filter((m) => m.cardUniqueId !== cardUniqueId)
            return (
              <li key={group.id}>
                <p className="text-sm">
                  <span className="font-semibold">{group.name}</span>{' '}
                  <span className="text-gray-600 dark:text-gray-400">
                    · {group.total} cards{group.author ? ` · by ${group.author}` : ''}
                  </span>
                </p>
                {group.description && <p className="text-xs text-gray-600 dark:text-gray-400">{group.description}</p>}
                {group.canEdit && (
                  <button type="button" onClick={() => setEditing(editing === group.id ? null : group.id)} aria-expanded={editing === group.id} className="text-xs underline">
                    {editing === group.id ? 'Done editing' : 'Remove or rate cards'}
                  </button>
                )}
                {editing === group.id && (
                  <div data-testid="group-editor" className="mt-2 space-y-1 rounded-md bg-gray-50 dark:bg-gray-900/40 p-2">
                    {group.members.map((member) => (
                      <div key={member.cardUniqueId} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="flex-1 min-w-[8rem]">{member.name}</span>
                        <label className="flex items-center gap-1">
                          <span className="sr-only">Rating for {member.name}</span>
                          <select
                            value={member.rating ?? ''}
                            onChange={(e) => editCard(group.id, member.cardUniqueId, { rating: (e.target.value || null) as Rating | null })}
                            className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-0.5 text-sm"
                          >
                            <option value="">not rated</option>
                            {RATINGS.map((r) => <option key={r} value={r}>{r}</option>)}
                          </select>
                        </label>
                        <button type="button" onClick={() => editCard(group.id, member.cardUniqueId, { excluded: true })} aria-label={`Remove ${member.name} from the group`} className="underline">
                          Remove
                        </button>
                      </div>
                    ))}
                    {group.excludedCards.map((removed) => (
                      <div key={removed.cardUniqueId} className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                        <span className="flex-1 line-through">{removed.name}</span>
                        <button type="button" onClick={() => editCard(group.id, removed.cardUniqueId, { excluded: false })} aria-label={`Put ${removed.name} back in the group`} className="underline">
                          Put back
                        </button>
                      </div>
                    ))}
                    {editError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{editError}</p>}
                  </div>
                )}
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {others.slice(0, SHOWN).map((member) => (
                    <li key={member.cardUniqueId} className="flex flex-col items-center gap-0.5">
                      <button
                        type="button"
                        disabled={!member.printingId}
                        onClick={() => member.printingId && onOpenCard(member.printingId)}
                        title={member.name}
                        aria-label={`Open ${member.name}`}
                        className="block rounded focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:outline-none hover:ring-2 hover:ring-blue-400"
                      >
                        {member.imageUrl ? (
                          <Image src={member.imageUrl} alt="" width={60} height={84} className="w-[60px] h-[84px] rounded object-cover" />
                        ) : (
                          <span className="flex w-[60px] h-[84px] items-center justify-center rounded bg-gray-200 dark:bg-gray-700 p-0.5 text-center text-[9px] leading-tight">{member.name}</span>
                        )}
                      </button>
                      {member.rating && <RatingBadge rating={member.rating} />}
                    </li>
                  ))}
                </ul>
                <a href={`/tags?${group.query}`} className="mt-1 inline-block text-sm underline">
                  See all {group.total} on this page
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
