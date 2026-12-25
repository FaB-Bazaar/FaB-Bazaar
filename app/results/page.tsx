"use client";

// /results — "My Results": the signed-in player's games across all their decks.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import MatchupMatrix, { type MatrixHero } from "@/components/results/MatchupMatrix";
import type { MatchupTally } from "@/lib/results/matchup-matrix";

interface MatrixData {
  tallies: MatchupTally[];
  heroes: Record<string, MatrixHero>;
}

export default function MyResultsPage() {
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<MatrixData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setError(null);
    fetch("/api/results/matrix")
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(body.error || "Could not load your results");
        if (!cancelled) setData(body.data);
      })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [user]);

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
      ) : !data ? (
        <p className="text-base text-gray-700 dark:text-gray-300">Loading…</p>
      ) : data.tallies.length === 0 ? (
        <p className="text-base text-gray-700 dark:text-gray-300">
          No games yet. Games you play on Talishar with a FaB Bazaar deck link show up here, as do results
          you add on a deck&apos;s Results tab.
        </p>
      ) : (
        <MatchupMatrix tallies={data.tallies} heroes={data.heroes} />
      )}
    </div>
  );
}
