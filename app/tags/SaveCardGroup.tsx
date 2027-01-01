'use client'

import { useId, useState } from 'react'
import { BookmarkPlus } from 'lucide-react'
import { GROUP_DESCRIPTION_MAX, GROUP_MAX_CARDS, GROUP_NAME_MAX } from '@/lib/card-groups/group-rules'

/**
 * Saves the filters /tags is showing as a named card group. `query` is the
 * page's own URL query string; the server runs the search and stores the cards.
 */
export function SaveCardGroup({ query, total, onSaved }: {
  query: string; total: number; onSaved: (name: string, count: number) => void
}) {
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tooMany = total > GROUP_MAX_CARDS

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true); setError(null)
    try {
      const res = await fetch('/api/card-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description, query }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Could not save this group')
      onSaved(body.data.name, body.data.total)
      setOpen(false); setName(''); setDescription('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this group')
    } finally {
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-semibold border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:outline-none"
      >
        <BookmarkPlus className="h-4 w-4" aria-hidden /> Save as a card group
      </button>
    )
  }

  return (
    <form onSubmit={save} data-testid="save-card-group" className="w-full rounded-md border border-gray-300 dark:border-gray-600 p-3 space-y-2">
      <p className="text-sm text-gray-700 dark:text-gray-200">
        Name these {total.toLocaleString()} cards as a group. Each of them will list the others as similar cards, and
        cards from future sets that match the same filters join on their own.
      </p>
      {tooMany && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          That is too many cards for a group ({GROUP_MAX_CARDS} at most). Narrow the filters first.
        </p>
      )}
      <div>
        <label htmlFor={`${uid}-name`} className="block text-sm font-medium mb-1">Group name</label>
        <input
          id={`${uid}-name`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={GROUP_NAME_MAX}
          placeholder="Cheap pressure boost attacks"
          className="w-full px-3 py-2 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm"
        />
      </div>
      <div>
        <label htmlFor={`${uid}-why`} className="block text-sm font-medium mb-1">What these cards have in common (optional)</label>
        <input
          id={`${uid}-why`} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={GROUP_DESCRIPTION_MAX}
          placeholder="A boost that still applies pressure"
          className="w-full px-3 py-2 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm"
        />
      </div>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving || tooMany || !name.trim()} className="px-3 py-1.5 rounded-md text-sm font-semibold bg-blue-600 text-white disabled:opacity-50">
          {saving ? 'Saving…' : 'Save group'}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={saving} className="px-3 py-1.5 rounded-md text-sm">Cancel</button>
      </div>
    </form>
  )
}
