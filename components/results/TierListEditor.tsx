"use client";

// Make or change a tier list: name it, name and colour the tiers, and place
// heroes by dragging them, or by picking a hero and then choosing where it
// goes (the way that works on a phone and with a keyboard). The moves are
// lib/tier-lists/tier-list.ts (moveHero / nudgeHero); the server checks the
// result again on save.
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { FORMAT_GROUP_LABELS } from "@/lib/results/matchup-matrix";
import {
  MAX_TIERS,
  TIER_COLORS,
  TIER_LABEL_MAX,
  TIER_LIST_FORMATS,
  TIER_LIST_NAME_MAX,
  moveHero,
  nudgeHero,
  type Tier,
  type TierColor,
  type TierListFormat,
} from "@/lib/tier-lists/tier-list";
import { FOCUS, HeroAvatar, type MatrixHero } from "./MatchupMatrix";
import { TIER_COLOR_CLASSES, type TierListData } from "./TierListCompare";

const STARTING_TIERS: Tier[] = ["S", "A", "B", "C", "D"].map((label, i) => ({ label, color: TIER_COLORS[i], heroes: [] }));
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Props {
  /** The list to change; null makes a new one. */
  list: TierListData | null;
  onSaved: (list: TierListData) => void;
  onCancel: () => void;
}

const INPUT =
  `rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 ${FOCUS}`;
const BUTTON =
  `inline-flex items-center justify-center gap-2 rounded-md border border-gray-300 px-3 py-2 text-base font-medium text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:border-dashed dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800 ${FOCUS}`;
const ICON_BUTTON =
  `inline-flex h-9 w-9 items-center justify-center rounded-md border border-gray-300 text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:border-dashed dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800 ${FOCUS}`;

export default function TierListEditor({ list, onSaved, onCancel }: Props) {
  const [name, setName] = useState(list?.name ?? "");
  const [format, setFormat] = useState<TierListFormat>(list?.format ?? "cc");
  const [tiers, setTiers] = useState<Tier[]>(list?.tiers ?? STARTING_TIERS);
  const [roster, setRoster] = useState<Record<string, MatrixHero> | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRoster(null);
    fetch(`/api/tier-lists/heroes?format=${format}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(body.error || "Could not load the heroes");
        if (!cancelled) setRoster(body.data.heroes);
      })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [format]);

  const heroName = (id: string) => roster?.[id]?.name ?? id;
  // Chips show the short name ("Kano") unless two heroes of the format share
  // it (Arakni, Huntsman / Arakni, Marionette), then the full name.
  const shortNameUses = useMemo(() => {
    const uses = new Map<string, number>();
    for (const hero of Object.values(roster ?? {})) {
      const short = hero.name.split(",")[0];
      uses.set(short, (uses.get(short) ?? 0) + 1);
    }
    return uses;
  }, [roster]);
  const chipName = (id: string) => {
    const short = heroName(id).split(",")[0];
    return (shortNameUses.get(short) ?? 0) > 1 ? heroName(id) : short;
  };
  const placed = useMemo(() => new Set(tiers.flatMap((t) => t.heroes)), [tiers]);
  const pool = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return Object.entries(roster ?? {})
      .filter(([id, hero]) => !placed.has(id) && (!q || hero.name.toLowerCase().includes(q)))
      .sort(([, a], [, b]) => a.name.localeCompare(b.name))
      .map(([id]) => id);
  }, [roster, placed, filter]);

  // A new format has different hero cards: heroes already placed go back to the pool.
  const chooseFormat = (next: TierListFormat) => {
    setFormat(next);
    setTiers((current) => current.map((t) => ({ ...t, heroes: [] })));
    setSelected(null);
  };

  const place = (hero: string, toTier: number | null, before?: string) =>
    setTiers((current) => moveHero(current, hero, toTier, before));
  const setTier = (index: number, patch: Partial<Tier>) =>
    setTiers((current) => current.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  const swapTiers = (index: number, by: -1 | 1) =>
    setTiers((current) => {
      const next = [...current];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });

  const dropHandlers = (toTier: number | null, before?: string) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move" as const; },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const hero = e.dataTransfer.getData("text/plain");
      if (hero) place(hero, toTier, before);
    },
  });

  // A plain function, not a component: a component declared here would be a new
  // type on every render and the chip would lose focus when picked.
  const heroChip = (id: string, tier: number | null) => {
    const isSelected = selected === id;
    return (
      <li key={id} {...(tier !== null ? dropHandlers(tier, id) : {})}>
        <button
          type="button"
          draggable
          data-hero-chip={id}
          title={heroName(id)}
          aria-pressed={isSelected}
          onDragStart={(e) => { e.dataTransfer.setData("text/plain", id); e.dataTransfer.effectAllowed = "move"; }}
          onClick={() => setSelected(isSelected ? null : id)}
          className={
            `flex w-44 cursor-grab items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm font-medium ${FOCUS} ` +
            (isSelected
              ? "border-t-[3px] border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-900/30 dark:text-blue-200"
              : "border-gray-300 text-gray-900 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-800")
          }
        >
          <HeroAvatar hero={roster?.[id]} id={id} />
          <span className="min-w-0 truncate">{isSelected ? "✓ " : ""}{chipName(id)}</span>
        </button>
      </li>
    );
  };

  const selectedTier = selected ? tiers.findIndex((t) => t.heroes.includes(selected)) : -1;

  const save = async () => {
    setError(null);
    if (!name.trim()) { setError("Give the list a name."); return; }
    if (tiers.some((t) => !t.label.trim())) { setError("Every tier needs a label."); return; }
    setSaving(true);
    try {
      const res = await fetch(list ? `/api/tier-lists/${list.id}` : "/api/tier-lists", {
        method: list ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, format, tiers }),
      });
      const body = await res.json();
      if (!res.ok || !body.success) throw new Error(body.error || "Could not save the list");
      onSaved(body.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the list");
      setSaving(false);
    }
  };

  return (
    <div data-tier-list-editor>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-base font-medium text-gray-700 dark:text-gray-300">
          List name
          <input
            value={name}
            maxLength={TIER_LIST_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            placeholder="Road to Nationals 2027 A"
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1 text-base font-medium text-gray-700 dark:text-gray-300">
          Format
          <select value={format} onChange={(e) => chooseFormat(e.target.value as TierListFormat)} className={`${INPUT} pr-8`}>
            {TIER_LIST_FORMATS.map((f) => <option key={f} value={f}>{FORMAT_GROUP_LABELS[f]}</option>)}
          </select>
        </label>
      </div>

      <p className="mb-3 text-base text-gray-700 dark:text-gray-300">
        Drag a hero into a tier. Or pick a hero, then choose where it goes.
      </p>

      <div className="overflow-hidden rounded-lg border border-gray-300 dark:border-gray-700">
        {tiers.map((tier, index) => (
          <div
            key={index}
            data-edit-tier={index}
            {...dropHandlers(index)}
            className={"flex flex-col sm:flex-row" + (index > 0 ? " border-t border-gray-300 dark:border-gray-700" : "")}
          >
            <div className={`flex shrink-0 flex-col gap-2 p-2 sm:w-64 ${TIER_COLOR_CLASSES[tier.color]}`}>
              <input
                aria-label={`Label of tier ${index + 1}`}
                value={tier.label}
                maxLength={TIER_LABEL_MAX}
                onChange={(e) => setTier(index, { label: e.target.value })}
                className={INPUT + " w-full font-bold"}
              />
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Colour of tier ${index + 1}`}
                  value={tier.color}
                  onChange={(e) => setTier(index, { color: e.target.value as TierColor })}
                  className={INPUT + " h-9 py-1 pr-8"}
                >
                  {TIER_COLORS.map((c) => <option key={c} value={c}>{capitalize(c)}</option>)}
                </select>
                <span className="inline-flex gap-1 rounded-md bg-white p-0.5 dark:bg-gray-900">
                  <button type="button" aria-label={`Move tier ${index + 1} up`} disabled={index === 0} onClick={() => swapTiers(index, -1)} className={ICON_BUTTON}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={`Move tier ${index + 1} down`} disabled={index === tiers.length - 1} onClick={() => swapTiers(index, 1)} className={ICON_BUTTON}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={`Remove tier ${index + 1}`} onClick={() => setTiers((current) => current.filter((_, i) => i !== index))} className={ICON_BUTTON}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </div>
            </div>
            <ul aria-label={`Heroes in ${tier.label || `tier ${index + 1}`}`} className="flex min-h-[4rem] flex-1 flex-wrap content-start gap-2 p-2">
              {tier.heroes.map((id) => heroChip(id, index))}
              {tier.heroes.length === 0 && (
                <li className="self-center px-2 text-base text-gray-700 dark:text-gray-300">No heroes yet</li>
              )}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-3">
        <button
          type="button"
          disabled={tiers.length >= MAX_TIERS}
          onClick={() => setTiers((current) => [
            ...current,
            { label: "", color: TIER_COLORS[Math.min(current.length, TIER_COLORS.length - 1)], heroes: [] },
          ])}
          className={BUTTON}
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Add a tier
        </button>
      </div>

      {selected && (
        <div
          data-move-bar
          role="group"
          aria-label={`Move ${heroName(selected)}`}
          className="sticky bottom-2 z-10 mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-blue-600 bg-white p-3 dark:border-blue-400 dark:bg-gray-900"
        >
          <span className="text-base font-semibold text-gray-900 dark:text-gray-100">{heroName(selected)} goes to:</span>
          {tiers.map((tier, index) => (
            <button
              key={index}
              type="button"
              aria-pressed={selectedTier === index}
              onClick={() => place(selected, index)}
              className={BUTTON + (selectedTier === index ? " border-t-[3px] border-blue-600 dark:border-blue-400" : "")}
            >
              {selectedTier === index ? "✓ " : ""}{tier.label || `Tier ${index + 1}`}
            </button>
          ))}
          {selectedTier !== -1 && (
            <>
              <button type="button" onClick={() => setTiers((c) => nudgeHero(c, selected, -1))} className={BUTTON}>← Earlier</button>
              <button type="button" onClick={() => setTiers((c) => nudgeHero(c, selected, 1))} className={BUTTON}>Later →</button>
              <button type="button" onClick={() => place(selected, null)} className={BUTTON}>Take off the list</button>
            </>
          )}
          <button type="button" onClick={() => setSelected(null)} className={BUTTON + " ml-auto"}>Done</button>
        </div>
      )}

      <section
        aria-label="Heroes not on the list"
        {...dropHandlers(null)}
        className="mt-4 rounded-lg border border-dashed border-gray-400 p-3 dark:border-gray-500"
      >
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
            Not on the list{roster ? ` (${Object.keys(roster).length - placed.size})` : ""}
          </h2>
          <input
            aria-label="Find a hero"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a hero"
            className={INPUT + " w-56"}
          />
        </div>
        {!roster ? (
          <p className="text-base text-gray-700 dark:text-gray-300">Loading heroes…</p>
        ) : pool.length === 0 ? (
          <p className="text-base text-gray-700 dark:text-gray-300">
            {filter.trim() ? "No hero by that name is left." : "Every hero is on the list."}
          </p>
        ) : (
          <ul data-hero-pool className="flex flex-wrap gap-2">
            {pool.map((id) => heroChip(id, null))}
          </ul>
        )}
      </section>

      {error && <p role="alert" className="mt-4 text-base text-red-700 dark:text-red-300">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className={`rounded-md border border-blue-700 bg-blue-700 px-4 py-2 text-base font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed ${FOCUS}`}
        >
          {saving ? "Saving…" : "Save list"}
        </button>
        <button type="button" onClick={onCancel} className={BUTTON}>Cancel</button>
      </div>
    </div>
  );
}
