"use client";

// /results — "My Results": the signed-in player's games across all their decks.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import MatchupMatrix, { Segment, type MatrixHero } from "@/components/results/MatchupMatrix";
import TierListCompare, { type TierListData } from "@/components/results/TierListCompare";
import TierListEditor from "@/components/results/TierListEditor";
import type { MatchupTally } from "@/lib/results/matchup-matrix";

interface MatrixData {
  tallies: MatchupTally[];
  heroes: Record<string, MatrixHero>;
}

// Time ranges, in days back from today; null = every game ever recorded.
const RANGES: { days: number | null; label: string; inWords: string }[] = [
  { days: 14, label: "Last 2 weeks", inWords: "in the last 2 weeks" },
  { days: 42, label: "Last 6 weeks", inWords: "in the last 6 weeks" },
  { days: 90, label: "Last 3 months", inWords: "in the last 3 months" },
  { days: 365, label: "Last year", inWords: "in the last year" },
  { days: null, label: "All time", inWords: "" },
];
// Old games are mostly against heroes that have since left the format.
const DEFAULT_DAYS = 42;

export default function MyResultsPage() {
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<MatrixData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(DEFAULT_DAYS);
  // The range the data on screen belongs to (the old matrix stays up while a new range loads).
  const [loadedDays, setLoadedDays] = useState<number | null | undefined>(undefined);
  // Tier lists: one tab each, next to the player's own results.
  const [lists, setLists] = useState<TierListData[]>([]);
  const [listHeroes, setListHeroes] = useState<Record<string, MatrixHero>>({});
  // "results" = the player's own results; otherwise a tier list id.
  const [tab, setTab] = useState<string>("results");
  // null = not editing; "new" = making a list; otherwise the id being changed.
  const [editing, setEditing] = useState<string | null>(null);

  const loadLists = () =>
    fetch("/api/tier-lists")
      .then((res) => res.json())
      .then((body) => {
        if (!body.success) return;
        setLists(body.data.lists);
        setListHeroes(body.data.heroes);
      })
      .catch(() => { /* the results still show without the lists */ });

  useEffect(() => {
    if (!user) return;
    // A link to one list (?list=<id>) opens on its tab.
    const wanted = new URLSearchParams(window.location.search).get("list");
    if (wanted) setTab(wanted);
    loadLists();
  }, [user]);

  const chooseTab = (next: string) => {
    setTab(next);
    setEditing(null);
    const url = new URL(window.location.href);
    if (next === "results") url.searchParams.delete("list");
    else url.searchParams.set("list", next);
    window.history.replaceState(null, "", url);
  };

  const activeList = lists.find((l) => l.id === tab) ?? null;
  const heroes = { ...listHeroes, ...(data?.heroes ?? {}) };

  const deleteList = async (id: string) => {
    const res = await fetch(`/api/tier-lists/${id}`, { method: "DELETE" });
    if (!res.ok) { setError("Could not delete the list"); return; }
    setLists((current) => current.filter((l) => l.id !== id));
    chooseTab("results");
  };

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setError(null);
    fetch(`/api/results/matrix${days ? `?days=${days}` : ""}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(body.error || "Could not load your results");
        if (!cancelled) { setData(body.data); setLoadedDays(days); }
      })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [user, days]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">My Results</h1>
      <p className="mb-6 mt-1 text-base text-gray-700 dark:text-gray-300">
        How you do against each hero, from every game recorded on your decks.
      </p>

      {authLoading ? (
        <p className="text-base text-gray-700 dark:text-gray-300">Loading…</p>
      ) : !user ? (
        <p className="text-base text-gray-700 dark:text-gray-300">
          <Link href="/auth/login?callbackUrl=%2Fresults" className="font-semibold text-blue-700 underline dark:text-blue-300">
            Sign in
          </Link>{" "}
          to see your results.
        </p>
      ) : error ? (
        <p role="alert" className="text-base text-red-700 dark:text-red-300">{error}</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Time range">
            {RANGES.map((r) => (
              <Segment key={r.label} pressed={days === r.days} onClick={() => setDays(r.days)}>
                {r.label}
              </Segment>
            ))}
          </div>
          <div className="mb-4 flex flex-wrap gap-2 border-b border-gray-300 pb-3 dark:border-gray-700" role="group" aria-label="My results or a tier list">
            <Segment pressed={editing !== "new" && !activeList} onClick={() => chooseTab("results")}>My results</Segment>
            {lists.map((l) => (
              <Segment key={l.id} pressed={editing !== "new" && activeList?.id === l.id} onClick={() => chooseTab(l.id)}>
                {l.name}
              </Segment>
            ))}
            <Segment pressed={editing === "new"} onClick={() => setEditing("new")}>+ New tier list</Segment>
          </div>
          {editing !== null ? (
            <TierListEditor
              key={editing}
              list={editing === "new" ? null : lists.find((l) => l.id === editing) ?? null}
              onCancel={() => setEditing(null)}
              onSaved={(saved) => {
                setLists((current) =>
                  current.some((l) => l.id === saved.id)
                    ? current.map((l) => (l.id === saved.id ? saved : l))
                    : [...current, saved]);
                loadLists();
                chooseTab(saved.id);
              }}
            />
          ) : !data ? (
            <p className="text-base text-gray-700 dark:text-gray-300">Loading…</p>
          ) : activeList ? (
            <div aria-busy={loadedDays !== days}>
              <TierListCompare
                key={activeList.id}
                list={activeList}
                tallies={data.tallies}
                heroes={heroes}
                onEdit={() => setEditing(activeList.id)}
                onDelete={() => deleteList(activeList.id)}
              />
            </div>
          ) : data.tallies.length === 0 && loadedDays ? (
            <p className="text-base text-gray-700 dark:text-gray-300">
              No games {RANGES.find((r) => r.days === loadedDays)?.inWords ?? "in this time range"}. Pick a longer
              time range to see older games.
            </p>
          ) : data.tallies.length === 0 ? (
            <p className="text-base text-gray-700 dark:text-gray-300">
              No games yet. Games you play on Talishar with a FaB Bazaar deck link show up here, as do results
              you add on a deck&apos;s Results tab.
            </p>
          ) : (
            <div aria-busy={loadedDays !== days}>
              <MatchupMatrix tallies={data.tallies} heroes={data.heroes} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
