"use client";

// "Do I own this?" — a deck (a Decks to Beat entry, or one of the user's own on
// /decks) compared with the signed-in user's collection, in a panel docked to
// the right edge of the page. It is
// not a modal: the deck grid stays usable, and picking another deck's link
// swaps the panel's contents. Collapses to a tab on the edge.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { decksClient } from "@/lib/client";
import { buildOwnershipPanel, type OwnershipPanelModel } from "@/lib/deck/ownership-panel";

const PITCH_DOT: Record<number, string> = {
  1: "bg-red-500",
  2: "bg-yellow-400",
  3: "bg-blue-500",
};
const PITCH_NAME: Record<number, string> = { 1: "red", 2: "yellow", 3: "blue" };

function PitchDot({ pitch }: { pitch: number }) {
  return (
    <span
      className={cn("inline-block h-2.5 w-2.5 shrink-0 rounded-full", PITCH_DOT[pitch] ?? "bg-gray-400 dark:bg-gray-500")}
      aria-hidden="true"
    />
  );
}

interface Preview { name: string; imageUrl: string; top: number }

// Card image shown beside the panel while a card's link is hovered or focused.
const PREVIEW_WIDTH = 240;
const PREVIEW_HEIGHT = 336;

/** The card's name as a link to its printing page (cheapest printing), opening in a new tab so the panel stays put. */
function CardLink({
  row,
  onPreview,
}: {
  row: { name: string; pitch: number; linkPrintingId: string; imageUrl: string | null };
  onPreview: (preview: Preview | null) => void;
}) {
  const show = (el: HTMLElement) => {
    if (!row.imageUrl) return;
    const rect = el.getBoundingClientRect();
    const top = Math.max(72, Math.min(rect.top + rect.height / 2 - PREVIEW_HEIGHT / 2, window.innerHeight - PREVIEW_HEIGHT - 8));
    onPreview({ name: row.name, imageUrl: row.imageUrl, top });
  };
  return (
    <Link
      href={`/printing/${row.linkPrintingId}`}
      target="_blank"
      rel="noopener"
      onMouseEnter={(e) => show(e.currentTarget)}
      onMouseLeave={() => onPreview(null)}
      onFocus={(e) => show(e.currentTarget)}
      onBlur={() => onPreview(null)}
      className="min-w-0 flex-1 truncate rounded text-gray-900 hover:text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-gray-100 dark:hover:text-blue-400"
    >
      {row.name}
      <span className="sr-only">
        {PITCH_NAME[row.pitch] ? ` (${PITCH_NAME[row.pitch]})` : ""}, opens the printing page in a new tab
      </span>
    </Link>
  );
}

interface DeckOwnershipPanelProps {
  deck: { publicId: string; name: string };
  /** Collapsed to the edge tab. Owned by the page, which gives the panel room only while it is expanded. */
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onClose: () => void;
}

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; model: OwnershipPanelModel };

export default function DeckOwnershipPanel({ deck, collapsed, onCollapsedChange, onClose }: DeckOwnershipPanelProps) {
  const setCollapsed = onCollapsedChange;
  const [state, setState] = useState<State>({ status: "loading" });
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    setPreview(null);
    decksClient
      .getInventoryComparison(deck.publicId, { binderMode: "all", matchBy: "card", playableOnly: true })
      .then((result) => {
        if (cancelled) return;
        if (result.success) setState({ status: "ready", model: buildOwnershipPanel(result.data) });
        else setState({ status: "error", message: result.error ?? "Could not compare this deck with your collection." });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error", message: "Could not compare this deck with your collection." });
      });
    return () => { cancelled = true; };
  }, [deck.publicId]);

  const model = state.status === "ready" ? state.model : null;
  const summary = useMemo(() => {
    if (!model) return null;
    const { needed, owned, short, percent } = model.totals;
    return { needed, owned, short, percent };
  }, [model]);

  if (collapsed) {
    return (
      <aside aria-label="Your collection compared with this deck" className="fixed right-0 top-28 z-40">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-expanded={false}
          className="flex items-center gap-1 rounded-l-md border border-r-0 border-gray-300 bg-white py-3 pl-1.5 pr-2 text-sm font-medium text-gray-800 shadow-lg hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span className="[writing-mode:vertical-rl]">
            Do I own this?{summary ? ` ${summary.percent}%` : ""}
          </span>
        </button>
      </aside>
    );
  }

  return (
    <>
    {preview && (
      // Decorative: the link already names the card. Sits just left of the panel; hidden where the panel is full width.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={preview.imageUrl}
        alt=""
        data-testid="ownership-card-preview"
        width={PREVIEW_WIDTH}
        height={PREVIEW_HEIGHT}
        className="pointer-events-none fixed right-[24.5rem] z-50 hidden rounded-xl shadow-2xl sm:block"
        style={{ top: preview.top, width: PREVIEW_WIDTH }}
      />
    )}
    <aside
      aria-label="Your collection compared with this deck"
      className="fixed bottom-0 right-0 top-16 z-40 flex w-full max-w-sm flex-col border-l border-gray-300 bg-white shadow-xl dark:border-gray-600 dark:bg-gray-800"
    >
      <div className="flex items-start gap-2 border-b border-gray-200 p-4 dark:border-gray-700">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-600 dark:text-gray-300">Do I own this?</p>
          <h2 className="truncate text-lg font-semibold text-gray-900 dark:text-gray-100" title={deck.name}>
            {deck.name}
          </h2>
          <Link
            href={`/decks/${deck.publicId}`}
            className="rounded text-sm text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-blue-400"
          >
            View deck
          </Link>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-expanded={true}
          aria-label="Collapse panel"
          className="rounded p-1.5 text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-gray-300 dark:hover:bg-gray-700"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="rounded p-1.5 text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-gray-300 dark:hover:bg-gray-700"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4" aria-live="polite">
        {state.status === "loading" && (
          <div className="space-y-3" aria-label="Loading">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-5 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
            ))}
          </div>
        )}

        {state.status === "error" && (
          <p className="text-sm text-red-700 dark:text-red-300">{state.message}</p>
        )}

        {model && summary && (
          <>
            <div className="mb-4">
              <p className="text-sm text-gray-900 dark:text-gray-100">
                You own <span className="font-semibold">{summary.owned}</span> of{" "}
                <span className="font-semibold">{summary.needed}</span> cards ({summary.percent}%)
              </p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={summary.percent}
                aria-label="Share of this deck you own"
              >
                <div className="h-full rounded-full bg-green-600" style={{ width: `${summary.percent}%` }} />
              </div>
              {summary.short > 0 && (
                <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
                  {summary.short} to get
                  {model.totals.cost > 0 && <> · about ${model.totals.cost.toFixed(2)} at TCG Low</>}
                  {model.unpriced > 0 && <> · {model.unpriced} with no price</>}
                </p>
              )}
              <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                Any printing of a card counts, from all your binders. Bench and tokens are left out.
              </p>
            </div>

            <section aria-labelledby="ownership-need">
              <h3 id="ownership-need" className="mb-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
                You need ({summary.short})
              </h3>
              {model.need.length === 0 ? (
                <p className="text-sm text-green-700 dark:text-green-400">You own every card in this deck.</p>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                  {model.need.map((row) => (
                    <li key={row.key} className="flex items-center gap-2 py-1.5 text-sm">
                      <span className="w-6 shrink-0 text-right font-medium tabular-nums text-gray-900 dark:text-gray-100">
                        {row.short}x
                      </span>
                      <PitchDot pitch={row.pitch} />
                      <CardLink row={row} onPreview={setPreview} />
                      {row.owned > 0 && (
                        <span className="shrink-0 text-xs text-gray-600 dark:text-gray-300">
                          have {row.owned} of {row.needed}
                        </span>
                      )}
                      <span className="w-16 shrink-0 text-right tabular-nums text-gray-700 dark:text-gray-300">
                        {row.cost === null ? "—" : `$${row.cost.toFixed(2)}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="ownership-have" className="mt-5">
              <h3 id="ownership-have" className="mb-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
                You have ({summary.owned})
              </h3>
              {model.have.length === 0 ? (
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  {summary.owned > 0 ? "Only part sets so far — see above." : "None of these cards are in your collection yet."}
                </p>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                  {model.have.map((row) => (
                    <li key={row.key} className="flex items-center gap-2 py-1.5 text-sm">
                      <span className="w-6 shrink-0 text-right font-medium tabular-nums text-gray-900 dark:text-gray-100">
                        {row.needed}x
                      </span>
                      <PitchDot pitch={row.pitch} />
                      <CardLink row={row} onPreview={setPreview} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </aside>
    </>
  );
}
