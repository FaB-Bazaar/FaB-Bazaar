"use client";

// The "My Results" matchup matrix: win rate + game count against each opposing
// hero, one row per hero played or per deck. All the maths is in
// lib/results/matchup-matrix.ts; this only draws it.
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import {
  FORMAT_GROUP_LABELS,
  buildMatchupMatrix,
  filterTalliesByOpponent,
  heatColor,
  opponentTraitOptions,
  sortMatrixRows,
  tierMatchups,
  winRatePct,
  type FormatGroup,
  type MatchupTally,
  type MatrixRow,
  type WinLoss,
} from "@/lib/results/matchup-matrix";

export interface MatrixHero {
  name: string;
  portraitUrl: string | null;
  isCardArt: boolean;
  classes?: string[];
  talents?: string[];
}

interface Props {
  tallies: MatchupTally[];
  heroes: Record<string, MatrixHero>;
}

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400";

export function formatCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(n);
}

export function HeroAvatar({ hero, id }: { hero: MatrixHero | undefined; id: string }) {
  const name = hero?.name ?? id;
  return (
    <span
      data-hero={id}
      title={name}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-gray-400 bg-gray-200 text-sm font-bold text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
    >
      {hero?.portraitUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={hero.portraitUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className={
            "h-full w-full object-cover object-top " +
            // A whole card image: zoom into the art at the top of the card.
            (hero.isCardArt ? "origin-top scale-[1.9] translate-y-[-8%]" : "")
          }
        />
      ) : (
        <span aria-hidden="true">{name.slice(0, 2)}</span>
      )}
    </span>
  );
}

export function Segment({
  pressed, onClick, children,
}: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={
        `rounded-md border px-3 py-2 text-base font-medium ${FOCUS} ` +
        (pressed
          ? "border-t-[3px] border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-900/30 dark:text-blue-200"
          : "border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800")
      }
    >
      {pressed ? "✓ " : ""}{children}
    </button>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function TraitSelect({ label, allLabel, value, options, onChange }: {
  label: string; allLabel: string; value: string | null; options: string[]; onChange: (value: string | null) => void;
}) {
  if (options.length === 0) return null;
  return (
    <label className="inline-flex items-center gap-2 text-base font-medium text-gray-700 dark:text-gray-300">
      {label}
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className={
          `w-44 rounded-md border py-2 pl-3 pr-8 text-base ${FOCUS} ` +
          (value
            ? "border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-900/30 dark:text-blue-200"
            : "border-gray-300 bg-white text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100")
        }
      >
        <option value="">{allLabel}</option>
        {options.map((o) => <option key={o} value={o}>{capitalize(o)}</option>)}
      </select>
    </label>
  );
}

function ResultCell({ record, opponent, label, strong }: {
  record: WinLoss | undefined; opponent: string; label: string; strong?: boolean;
}) {
  const pct = record ? winRatePct(record.wins, record.games) : null;
  const edge = strong ? " border-r-4 border-r-gray-400 dark:border-r-gray-500" : "";
  if (!record || pct === null) {
    return (
      <td
        data-opponent={opponent}
        aria-label={`${label}: no games`}
        className={"border border-gray-300 px-2 py-2 text-center text-base text-gray-600 dark:border-gray-700 dark:text-gray-400" + edge}
      >
        —
      </td>
    );
  }
  const losses = record.games - record.wins;
  return (
    <td
      data-opponent={opponent}
      title={`${label}: ${record.wins} ${record.wins === 1 ? "win" : "wins"}, ${losses} ${losses === 1 ? "loss" : "losses"}`}
      style={{ backgroundColor: heatColor(pct) }}
      className={"border border-gray-300 px-2 py-2 text-center dark:border-gray-700" + edge}
    >
      <div className="text-base font-bold leading-tight text-gray-900 dark:text-gray-100">{pct}%</div>
      <div className="text-sm leading-tight text-gray-700 dark:text-gray-300">{formatCount(record.games)}</div>
    </td>
  );
}

// A row's opposing heroes grouped into win-rate tiers, best first: the answer
// to "what am I good against?" without scanning a wide table.
function TierList({ row, heroes }: { row: MatrixRow; heroes: Record<string, MatrixHero> }) {
  const heroName = (id: string) => heroes[id]?.name ?? id;
  const tiers = tierMatchups(row);
  const totalPct = winRatePct(row.total.wins, row.total.games);
  const title = row.deckName ?? heroName(row.hero);
  // Chips show the short name ("Kano"), unless two opposing heroes share it
  // (Arakni, Huntsman / Arakni, Marionette) — then the full name.
  const shortName = (id: string) => heroName(id).split(",")[0];
  const shortNameUses = new Map<string, number>();
  for (const id of Object.keys(row.cells)) shortNameUses.set(shortName(id), (shortNameUses.get(shortName(id)) ?? 0) + 1);
  const chipName = (id: string) => ((shortNameUses.get(shortName(id)) ?? 0) > 1 ? heroName(id) : shortName(id));
  return (
    <section
      data-row={row.key}
      aria-label={title}
      className="overflow-hidden rounded-lg border border-gray-300 dark:border-gray-700"
    >
      <div className="flex flex-wrap items-center gap-3 bg-gray-100 px-3 py-2 dark:bg-gray-900">
        <HeroAvatar hero={heroes[row.hero]} id={row.hero} />
        <div className="min-w-0 flex-1">
          {row.deckPublicId ? (
            <>
              <Link
                href={`/decks/${row.deckPublicId}`}
                className={`block truncate text-base font-semibold text-blue-700 hover:underline dark:text-blue-300 ${FOCUS}`}
              >
                {row.deckName}
              </Link>
              <div className="truncate text-sm text-gray-700 dark:text-gray-300">{heroName(row.hero)}</div>
            </>
          ) : (
            <h2 className="truncate text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
          )}
        </div>
        {totalPct !== null && (
          <div data-total className="text-base text-gray-900 dark:text-gray-100">
            <span className="font-bold">{totalPct}%</span> overall · {formatCount(row.total.games)}{" "}
            {row.total.games === 1 ? "game" : "games"}
          </div>
        )}
      </div>
      {tiers.map(({ tier, matchups }) => (
        <div
          key={tier.id}
          data-tier={tier.id}
          role="group"
          aria-label={`${tier.label}, ${tier.range}`}
          className="flex border-t border-gray-300 dark:border-gray-700"
        >
          <div
            style={{ backgroundColor: heatColor((tier.minPct + tier.maxPct) / 2) }}
            className="flex w-28 shrink-0 flex-col justify-center px-3 py-2"
          >
            <div className="text-base font-bold text-gray-900 dark:text-gray-100">{tier.label}</div>
            <div className="text-sm text-gray-700 dark:text-gray-300">{tier.range}</div>
          </div>
          <ul className="flex flex-1 flex-wrap gap-2 p-2">
            {matchups.map((m) => {
              const losses = m.games - m.wins;
              const name = heroName(m.opponentHero);
              return (
                <li
                  key={m.opponentHero}
                  data-opponent={m.opponentHero}
                  title={`vs ${name}: ${m.wins} ${m.wins === 1 ? "win" : "wins"}, ${losses} ${losses === 1 ? "loss" : "losses"}`}
                  style={{ backgroundColor: heatColor(m.pct) }}
                  className="flex w-48 items-center gap-2 rounded-md border border-gray-300 px-2 py-1.5 dark:border-gray-700"
                >
                  <HeroAvatar hero={heroes[m.opponentHero]} id={m.opponentHero} />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                      {chipName(m.opponentHero)}
                    </div>
                    <div className="whitespace-nowrap text-sm leading-tight text-gray-700 dark:text-gray-300">
                      <span className="text-base font-bold text-gray-900 dark:text-gray-100">{m.pct}%</span>{" "}
                      · {formatCount(m.games)} {m.games === 1 ? "game" : "games"}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

type View = "tiers" | "grid";
const VIEW_KEY = "results-matrix-view";

export default function MatchupMatrix({ tallies, heroes }: Props) {
  // Only ever rendered in the browser (after the results load), so reading the
  // remembered view here cannot disagree with server HTML.
  const [view, setView] = useState<View>(() => {
    try { return window.localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "tiers"; } catch { return "tiers"; }
  });
  const chooseView = (next: View) => {
    setView(next);
    try { window.localStorage.setItem(VIEW_KEY, next); } catch { /* private mode */ }
  };
  const [groupBy, setGroupBy] = useState<"hero" | "deck">("hero");
  const [chosenFormat, setChosenFormat] = useState<FormatGroup | "all" | null>(null);
  const [sort, setSort] = useState<{ column: string; direction: "asc" | "desc" } | null>(null);
  const [chosenClass, setChosenClass] = useState<string | null>(null);
  const [chosenTalent, setChosenTalent] = useState<string | null>(null);

  // Formats this player has games in, most played first; open on the biggest.
  const formats = useMemo(
    () => buildMatchupMatrix(tallies, { groupBy: "hero", format: "all" }).formats,
    [tallies],
  );
  // A format picked earlier may have no games in a new time range.
  const chosenStillThere = chosenFormat === "all" || formats.some((f) => f.format === chosenFormat);
  const format = (chosenStillThere ? chosenFormat : null) ?? formats[0]?.format ?? "all";

  // Classes and talents among the opposing heroes of this format. A pick that
  // a new format or time range no longer has falls back to "all".
  const traitOptions = useMemo(
    () => opponentTraitOptions(format === "all" ? tallies : tallies.filter((t) => t.format === format), heroes),
    [tallies, format, heroes],
  );
  const heroClass = chosenClass && traitOptions.classes.includes(chosenClass) ? chosenClass : null;
  const talent = chosenTalent && traitOptions.talents.includes(chosenTalent) ? chosenTalent : null;
  const filtered = heroClass !== null || talent !== null;

  const matrix = useMemo(
    () => buildMatchupMatrix(filterTalliesByOpponent(tallies, heroes, { heroClass, talent }), { groupBy, format }),
    [tallies, heroes, heroClass, talent, groupBy, format],
  );
  const rows = useMemo(
    () => sortMatrixRows(matrix.rows, sort?.column ?? null, sort?.direction ?? "desc"),
    [matrix.rows, sort],
  );

  const heroName = (id: string) => heroes[id]?.name ?? id;
  const allGames = formats.reduce((n, f) => n + f.games, 0);

  // desc → asc → back to most-played order.
  const cycleSort = (column: string) =>
    setSort((current) => {
      if (current?.column !== column) return { column, direction: "desc" };
      return current.direction === "desc" ? { column, direction: "asc" } : null;
    });

  const SortButton = ({ column, label }: { column: string; label: string }) => {
    const active = sort?.column === column ? sort.direction : null;
    const Icon = active === "desc" ? ArrowDown : active === "asc" ? ArrowUp : ArrowUpDown;
    return (
      <button
        type="button"
        aria-label={label}
        onClick={() => cycleSort(column)}
        className={
          `mt-1 inline-flex h-8 w-8 items-center justify-center rounded ${FOCUS} ` +
          (active
            ? "border border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300"
            : "text-gray-600 hover:bg-gray-200 dark:text-gray-300 dark:hover:bg-gray-700")
        }
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  };
  const ariaSort = (column: string) =>
    sort?.column === column ? (sort.direction === "asc" ? "ascending" : "descending") : undefined;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="View">
          <Segment pressed={view === "tiers"} onClick={() => chooseView("tiers")}>Tiers</Segment>
          <Segment pressed={view === "grid"} onClick={() => chooseView("grid")}>Grid</Segment>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Rows">
          <Segment pressed={groupBy === "hero"} onClick={() => { setGroupBy("hero"); setSort(null); }}>By hero</Segment>
          <Segment pressed={groupBy === "deck"} onClick={() => { setGroupBy("deck"); setSort(null); }}>By deck</Segment>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Format">
          {formats.map((f) => (
            <Segment key={f.format} pressed={format === f.format} onClick={() => setChosenFormat(f.format)}>
              {FORMAT_GROUP_LABELS[f.format]} ({formatCount(f.games)})
            </Segment>
          ))}
          {formats.length > 1 && (
            <Segment pressed={format === "all"} onClick={() => setChosenFormat("all")}>
              All formats ({formatCount(allGames)})
            </Segment>
          )}
        </div>
        {/* Always a line of its own, with fixed-width pickers: picking a class
            must not re-wrap the controls and push the table down. */}
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2" role="group" aria-label="Opposing heroes">
          <TraitSelect label="Opposing class" allLabel="All classes" value={heroClass} options={traitOptions.classes} onChange={setChosenClass} />
          <TraitSelect label="Talent" allLabel="All talents" value={talent} options={traitOptions.talents} onChange={setChosenTalent} />
          {filtered && (
            <button
              type="button"
              onClick={() => { setChosenClass(null); setChosenTalent(null); }}
              className={`rounded-sm text-base font-medium text-blue-700 underline dark:text-blue-300 ${FOCUS}`}
            >
              Show all heroes
            </button>
          )}
        </div>
      </div>

      {matrix.columns.length === 0 ? (
        <p className="rounded-lg border border-gray-300 px-4 py-6 text-base text-gray-700 dark:border-gray-700 dark:text-gray-300">
          No games against {[talent, heroClass].filter(Boolean).map((s) => capitalize(s!)).join(" ")} heroes here.
        </p>
      ) : view === "tiers" ? (
        <div className="space-y-4">
          {rows.map((row) => <TierList key={row.key} row={row} heroes={heroes} />)}
        </div>
      ) : (
      <div className="overflow-x-auto rounded-lg border border-gray-300 dark:border-gray-700">
        <table className="border-collapse text-left">
          <caption className="sr-only">
            Win rate and number of games against each opposing hero, {groupBy === "hero" ? "by hero played" : "by deck"}
          </caption>
          <thead>
            <tr className="bg-gray-100 dark:bg-gray-900">
              <th scope="col" className="sticky left-0 z-10 min-w-[13rem] bg-gray-100 px-3 py-2 text-base font-semibold text-gray-900 dark:bg-gray-900 dark:text-gray-100">
                {groupBy === "hero" ? "Hero" : "Deck"}
              </th>
              <th
                scope="col"
                data-opponent="total"
                aria-sort={ariaSort("total")}
                className="border-r-4 border-r-gray-400 px-2 py-2 text-center text-base font-semibold text-gray-900 dark:border-r-gray-500 dark:text-gray-100"
              >
                <div className="flex h-11 items-center justify-center">Totals</div>
                <SortButton column="total" label="Sort by overall win rate" />
              </th>
              {matrix.columns.map((c) => (
                <th
                  key={c.opponentHero}
                  scope="col"
                  data-opponent={c.opponentHero}
                  aria-sort={ariaSort(c.opponentHero)}
                  className="min-w-[4.25rem] px-2 py-2 text-center"
                >
                  <HeroAvatar hero={heroes[c.opponentHero]} id={c.opponentHero} />
                  <span className="sr-only">{heroName(c.opponentHero)}</span>
                  <div>
                    <SortButton column={c.opponentHero} label={`Sort by win rate against ${heroName(c.opponentHero)}`} />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="sticky left-0 z-10 border border-gray-300 bg-white px-3 py-2 font-normal dark:border-gray-700 dark:bg-gray-900">
                  <div className="flex items-center gap-3">
                    <HeroAvatar hero={heroes[row.hero]} id={row.hero} />
                    {row.deckPublicId ? (
                      <div className="min-w-0">
                        <Link
                          href={`/decks/${row.deckPublicId}`}
                          className={`block max-w-[14rem] truncate text-base font-semibold text-blue-700 hover:underline dark:text-blue-300 ${FOCUS}`}
                        >
                          {row.deckName}
                        </Link>
                        <div className="max-w-[14rem] truncate text-sm text-gray-700 dark:text-gray-300">{heroName(row.hero)}</div>
                      </div>
                    ) : (
                      <span className="whitespace-nowrap text-base font-semibold text-gray-900 dark:text-gray-100">{heroName(row.hero)}</span>
                    )}
                  </div>
                </th>
                <ResultCell record={row.total} opponent="total" label="All games" strong />
                {matrix.columns.map((c) => (
                  <ResultCell
                    key={c.opponentHero}
                    record={row.cells[c.opponentHero]}
                    opponent={c.opponentHero}
                    label={`vs ${heroName(c.opponentHero)}`}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">
        {view === "tiers"
          ? "Opposing heroes are grouped by your win rate against them, best first. Inside a tier, the higher win rate comes first, then the hero you played more."
          : "Each cell is your win rate with the number of games under it. Red is below 50%, green is above. Opposing heroes are ordered by how often you played them."}
        {filtered ? " Totals count only the heroes shown." : ""}
      </p>
    </div>
  );
}
