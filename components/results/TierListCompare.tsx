"use client";

// One tier list laid over the player's own results: the list's tiers as rows,
// each hero tile carrying the player's record against that hero. The maths is
// in lib/tier-lists/tier-list.ts (compareWithTierList); this only draws it.
import { useMemo, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import {
  FORMAT_GROUP_LABELS,
  buildMatchupMatrix,
  heatColor,
  winRatePct,
  type MatchupTally,
  type WinLoss,
} from "@/lib/results/matchup-matrix";
import { compareWithTierList, type HeroRecord, type Tier, type TierColor, type TierListFormat } from "@/lib/tier-lists/tier-list";
import { FOCUS, HeroAvatar, formatCount, type MatrixHero } from "./MatchupMatrix";

export interface TierListData {
  id: string;
  name: string;
  format: TierListFormat;
  tiers: Tier[];
}

// Label cells are solid so a list reads like the picture it came from. Every
// pair is at least 4.5:1; the label text names the tier, so colour is never
// the only cue.
export const TIER_COLOR_CLASSES: Record<TierColor, string> = {
  red: "bg-red-700 text-white",
  orange: "bg-orange-500 text-gray-950",
  yellow: "bg-yellow-400 text-gray-950",
  green: "bg-green-500 text-gray-950",
  purple: "bg-purple-700 text-white",
  blue: "bg-blue-700 text-white",
  gray: "bg-gray-600 text-white",
};

const games = (n: number) => `${formatCount(n)} ${n === 1 ? "game" : "games"}`;

function recordText(total: WinLoss): string {
  const pct = winRatePct(total.wins, total.games);
  return pct === null ? "No games" : `${pct}% · ${games(total.games)}`;
}

function HeroTile({ record, hero, name }: { record: HeroRecord; hero: MatrixHero | undefined; name: string }) {
  const fullName = hero?.name ?? record.hero;
  const losses = record.games - record.wins;
  const played = record.pct !== null;
  return (
    <li
      data-opponent={record.hero}
      data-played={played}
      title={played
        ? `vs ${fullName}: ${record.wins} ${record.wins === 1 ? "win" : "wins"}, ${losses} ${losses === 1 ? "loss" : "losses"}`
        : `vs ${fullName}: no games`}
      style={played ? { backgroundColor: heatColor(record.pct!) } : undefined}
      className={
        "flex w-48 items-center gap-2 rounded-md border px-2 py-1.5 " +
        (played ? "border-gray-300 dark:border-gray-700" : "border-dashed border-gray-400 dark:border-gray-500")
      }
    >
      <HeroAvatar hero={hero} id={record.hero} />
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{name}</div>
        <div className="whitespace-nowrap text-sm leading-tight text-gray-700 dark:text-gray-300">
          {played ? (
            <>
              <span className="text-base font-bold text-gray-900 dark:text-gray-100">{record.pct}%</span> · {games(record.games)}
            </>
          ) : "No games"}
        </div>
      </div>
    </li>
  );
}

interface Props {
  list: TierListData;
  tallies: MatchupTally[];
  heroes: Record<string, MatrixHero>;
  onEdit: () => void;
  onDelete: () => Promise<void> | void;
}

export default function TierListCompare({ list, tallies, heroes, onEdit, onDelete }: Props) {
  const [deck, setDeck] = useState<string>("all");
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Only games in the list's own format count.
  const matrix = useMemo(
    () => buildMatchupMatrix(tallies, { groupBy: "deck", format: list.format }),
    [tallies, list.format],
  );
  const chosenRow = matrix.rows.find((r) => r.key === deck);
  const cells = useMemo<Record<string, WinLoss>>(
    () => chosenRow?.cells ?? Object.fromEntries(matrix.columns.map((c) => [c.opponentHero, { games: c.games, wins: c.wins }])),
    [chosenRow, matrix.columns],
  );
  const comparison = useMemo(() => compareWithTierList(cells, list.tiers), [cells, list.tiers]);

  const listed = comparison.tiers.reduce<WinLoss>(
    (sum, t) => ({ games: sum.games + t.total.games, wins: sum.wins + t.total.wins }), { games: 0, wins: 0 },
  );
  const heroCount = list.tiers.reduce((n, t) => n + t.heroes.length, 0);
  const unplayed = comparison.tiers.reduce((n, t) => n + t.heroes.filter((h) => h.pct === null).length, 0);

  // Short name ("Kano") unless two heroes on screen share it, then the full name.
  const heroName = (id: string) => heroes[id]?.name ?? id;
  const shortName = (id: string) => heroName(id).split(",")[0];
  const uses = new Map<string, number>();
  for (const id of [...list.tiers.flatMap((t) => t.heroes), ...comparison.unlisted.map((h) => h.hero)]) {
    uses.set(shortName(id), (uses.get(shortName(id)) ?? 0) + 1);
  }
  const tileName = (id: string) => ((uses.get(shortName(id)) ?? 0) > 1 ? heroName(id) : shortName(id));

  const buttonClass =
    `inline-flex items-center gap-2 rounded-md border border-gray-300 px-3 py-2 text-base font-medium text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800 ${FOCUS}`;

  return (
    <div data-tier-list={list.id}>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        {matrix.rows.length > 0 && (
          <label className="inline-flex items-center gap-2 text-base font-medium text-gray-700 dark:text-gray-300">
            Playing
            <select
              value={chosenRow ? deck : "all"}
              onChange={(e) => setDeck(e.target.value)}
              className={`w-64 rounded-md border border-gray-300 bg-white py-2 pl-3 pr-8 text-base text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 ${FOCUS}`}
            >
              <option value="all">All my decks ({games(matrix.total.games)})</option>
              {matrix.rows.map((r) => (
                <option key={r.key} value={r.key}>{r.deckName} ({games(r.total.games)})</option>
              ))}
            </select>
          </label>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {confirmingDelete ? (
            <>
              <span className="text-base text-gray-900 dark:text-gray-100">Delete this list for good?</span>
              <button type="button" onClick={() => onDelete()} className={`${buttonClass} border-red-700 text-red-700 dark:border-red-400 dark:text-red-300`}>
                Yes, delete
              </button>
              <button type="button" onClick={() => setConfirmingDelete(false)} className={buttonClass}>Keep it</button>
            </>
          ) : (
            <>
              <button type="button" onClick={onEdit} className={buttonClass}>
                <Pencil className="h-4 w-4" aria-hidden="true" /> Edit list
              </button>
              <button type="button" onClick={() => setConfirmingDelete(true)} className={buttonClass}>
                <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
              </button>
            </>
          )}
        </div>
      </div>

      <section aria-label={list.name} className="overflow-hidden rounded-lg border border-gray-300 dark:border-gray-700">
        <div className="flex flex-wrap items-center gap-3 bg-gray-100 px-3 py-2 dark:bg-gray-900">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-gray-900 dark:text-gray-100">{list.name}</h2>
            <div className="text-sm text-gray-700 dark:text-gray-300">
              {FORMAT_GROUP_LABELS[list.format]} · {heroCount} {heroCount === 1 ? "hero" : "heroes"}
              {unplayed > 0 ? ` · ${unplayed} not played yet` : ""}
            </div>
          </div>
          <div data-total className="text-base text-gray-900 dark:text-gray-100">
            {listed.games > 0 ? (
              <><span className="font-bold">{winRatePct(listed.wins, listed.games)}%</span> against this list · {games(listed.games)}</>
            ) : "No games against this list"}
          </div>
        </div>

        {list.tiers.length === 0 && (
          <p className="border-t border-gray-300 px-4 py-6 text-base text-gray-700 dark:border-gray-700 dark:text-gray-300">
            This list has no tiers yet. Choose Edit list to add some.
          </p>
        )}

        {comparison.tiers.map((tier, index) => (
          <div
            key={index}
            data-tier={tier.label}
            role="group"
            aria-label={`${tier.label}: ${recordText(tier.total)}`}
            className="flex border-t border-gray-300 dark:border-gray-700"
          >
            <div className={`flex w-40 shrink-0 flex-col justify-center px-3 py-2 ${TIER_COLOR_CLASSES[tier.color]}`}>
              <div className="text-base font-bold leading-tight">{tier.label}</div>
              <div data-tier-record className="mt-1 text-sm font-medium">{recordText(tier.total)}</div>
            </div>
            <ul className="flex flex-1 flex-wrap gap-2 p-2">
              {tier.heroes.map((h) => <HeroTile key={h.hero} record={h} hero={heroes[h.hero]} name={tileName(h.hero)} />)}
            </ul>
          </div>
        ))}

        {comparison.unlisted.length > 0 && (
          <div data-tier="unlisted" role="group" aria-label="Not on this list" className="flex border-t border-gray-300 dark:border-gray-700">
            <div className="flex w-40 shrink-0 flex-col justify-center border-r border-dashed border-gray-400 px-3 py-2 dark:border-gray-500">
              <div className="text-base font-bold leading-tight text-gray-900 dark:text-gray-100">Not on this list</div>
              <div className="mt-1 text-sm text-gray-700 dark:text-gray-300">Heroes you played</div>
            </div>
            <ul className="flex flex-1 flex-wrap gap-2 p-2">
              {comparison.unlisted.map((h) => <HeroTile key={h.hero} record={h} hero={heroes[h.hero]} name={tileName(h.hero)} />)}
            </ul>
          </div>
        )}
      </section>
      <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">
        Heroes are in the list&apos;s order. Each tile is your win rate against that hero; red is below 50%, green is above.
        A dashed tile is a hero you have no games against in this time range. Only {FORMAT_GROUP_LABELS[list.format]} games count.
      </p>
    </div>
  );
}
