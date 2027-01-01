'use client'

import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  THEMES, PLAYSTYLES, guidesForPlaystyle, heroQuery, heroTrailQuery, themeQuery, visibleThemeTags,
  type HeroGuide, type PlaystyleId, type Theme,
} from '@/lib/tags/supersets'

interface TagInfo { id: string; label: string; def: string; cardCount: number }

const sectionHeading = 'text-lg font-bold text-gray-900 dark:text-gray-100'
const hint = 'text-sm text-gray-600 dark:text-gray-300'
const focusRing = 'focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:outline-none'
const tile = cn(
  'text-left rounded-lg border px-3 py-2.5 transition-colors', focusRing,
  'bg-gray-50 border-gray-200 hover:border-gray-400 dark:bg-gray-800/60 dark:border-gray-700 dark:hover:border-gray-500',
)
const tileActive = 'bg-blue-100 border-blue-500 dark:bg-blue-900/60 dark:border-blue-400'
const detailBox = 'rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3'

/**
 * What /tags shows before anything is picked: ways in that start from the
 * player's question rather than from the tag list. Every button opens an
 * ordinary /tags search (`onOpen` gets its URL query string).
 */
export function TagsStartHere({ defs, onOpen }: {
  defs: TagInfo[]
  onOpen: (query: string) => void
}) {
  const [themeId, setThemeId] = useState<string | null>(null)
  const [playstyle, setPlaystyle] = useState<PlaystyleId | null>(null)
  const [heroId, setHeroId] = useState<string | null>(null)

  const byId = useMemo(() => new Map(defs.map((d) => [d.id, d])), [defs])
  const known = useMemo(() => new Set(byId.keys()), [byId])
  // A theme whose tags do not exist here yet and that has no other search has nothing to open.
  const themes = useMemo(
    () => THEMES.filter((t) => visibleThemeTags(t, known).length + t.trails.length > 0),
    [known],
  )
  const theme = themes.find((t) => t.id === themeId) ?? null
  const heroes = playstyle ? guidesForPlaystyle(playstyle) : []
  const hero = heroes.find((g) => g.hero === heroId) ?? null

  return (
    <div data-testid="tags-start" className="space-y-8">
      <section className="space-y-3">
        <div>
          <h2 className={sectionHeading}>Start with a question</h2>
          <p className={hint}>Pick what you are trying to do. Each one gathers the tags that answer it.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
          {themes.map((t) => (
            <button
              key={t.id}
              onClick={() => setThemeId(t.id === themeId ? null : t.id)}
              aria-pressed={t.id === themeId}
              className={cn(tile, t.id === themeId && tileActive)}
            >
              <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">{t.title}</span>
              <span className="block text-sm text-gray-600 dark:text-gray-300">{t.prompt}</span>
            </button>
          ))}
        </div>
        {theme && <ThemeDetail theme={theme} byId={byId} known={known} onOpen={onOpen} />}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className={sectionHeading}>Start with a hero</h2>
          <p className={hint}>Pick how you like to play, then a hero, to see the mechanics that hero is built on.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {PLAYSTYLES.map((p) => (
            <button
              key={p.id}
              onClick={() => { setPlaystyle(p.id === playstyle ? null : p.id); setHeroId(null) }}
              aria-pressed={p.id === playstyle}
              title={p.blurb}
              className={cn(tile, 'py-1.5 text-sm font-medium text-gray-900 dark:text-gray-100', p.id === playstyle && tileActive)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {playstyle && (
          <>
            <p className={hint}>{PLAYSTYLES.find((p) => p.id === playstyle)?.blurb}</p>
            <div className="flex flex-wrap gap-2">
              {heroes.map((g) => (
                <button
                  key={g.hero}
                  onClick={() => setHeroId(g.hero === heroId ? null : g.hero)}
                  aria-pressed={g.hero === heroId}
                  className={cn(tile, 'py-1.5', g.hero === heroId && tileActive)}
                >
                  <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">{g.name}</span>
                  <span className="block text-xs text-gray-600 dark:text-gray-400">{g.classLine}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {hero && <HeroDetail hero={hero} onOpen={onOpen} />}
      </section>
    </div>
  )
}

function OpenRow({ label, blurb, count, onClick }: {
  label: string; blurb?: string; count?: number; onClick: () => void
}) {
  return (
    <button onClick={onClick} className={cn(tile, 'w-full flex items-start justify-between gap-3')}>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">
          {label}
          {count !== undefined && <span className="ml-1.5 text-xs font-normal text-gray-500 dark:text-gray-400">({count})</span>}
        </span>
        {blurb && <span className="block text-xs text-gray-600 dark:text-gray-400 leading-snug line-clamp-2">{blurb}</span>}
      </span>
      <ArrowRight className="w-4 h-4 mt-0.5 shrink-0 text-gray-400" aria-hidden />
    </button>
  )
}

function ThemeDetail({ theme, byId, known, onOpen }: {
  theme: Theme; byId: Map<string, TagInfo>; known: ReadonlySet<string>; onOpen: (query: string) => void
}) {
  const tags = visibleThemeTags(theme, known)
  return (
    <div data-testid="theme-detail" className={detailBox}>
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{theme.prompt}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
        {tags.map((id) => {
          const def = byId.get(id)!
          return <OpenRow key={id} label={def.label} blurb={def.def} count={def.cardCount} onClick={() => onOpen(themeQuery({ tags: [id] }))} />
        })}
        {theme.trails.map((t) => (
          <OpenRow key={t.query} label={t.label} blurb={t.blurb} onClick={() => onOpen(t.query)} />
        ))}
      </div>
      {tags.length > 1 && (
        <button
          onClick={() => onOpen(themeQuery({ tags }))}
          className={cn('text-sm font-medium text-blue-700 dark:text-blue-300 hover:underline rounded', focusRing)}
        >
          Show every card with any of these {tags.length} tags
        </button>
      )}
    </div>
  )
}

function HeroDetail({ hero, onOpen }: { hero: HeroGuide; onOpen: (query: string) => void }) {
  return (
    <div data-testid="hero-detail" className={detailBox}>
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
        {hero.name} <span className="font-normal text-gray-600 dark:text-gray-400">· {hero.classLine}</span>
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
        {hero.trails.map((t) => (
          <OpenRow key={t.query} label={t.label} blurb={t.blurb} onClick={() => onOpen(heroTrailQuery(hero, t))} />
        ))}
        <OpenRow
          label={`Everything ${hero.name} can play`}
          blurb="The hero's whole card pool, generic cards included. Add filters or tags from there."
          onClick={() => onOpen(heroQuery(hero))}
        />
      </div>
    </div>
  )
}
