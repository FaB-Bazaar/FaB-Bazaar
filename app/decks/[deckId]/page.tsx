"use client";

// The deck page: a Canva-style left rail (icon + word) with a flyout panel, so
// the tools that live behind Cmd+K chords and small chips on the classic page
// (now /decks/[id]/deprecated) are visible and labelled. Reuses the classic
// page's building blocks: useDeckEditor for data, DeckEditorListView for the
// deck itself, QuickAddCardDialog for adds, and the `deck-highlight-*` events
// for highlighting. On phones the route renders the classic page's mobile
// experience instead (DeckPageRoute).

import { useEffect, useMemo, useState, type ComponentProps, type ComponentType, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, BarChart3, ClipboardList, Command, DollarSign, FileText, History, Loader2, MoreHorizontal, MoreVertical, Search, Swords, Trophy, Tv } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useDeckEditor, type SwapTarget } from "@/hooks/deck/useDeckEditor";
import type { DeckCategory } from "@/lib/services/contracts/IDeckService";
import { decksClient } from "@/lib/client";
import DeckEditorListView from "@/components/deck/editor/DeckEditorListView";
import { useDeckCommandHud } from "@/components/deck/editor/useDeckCommandHud";
import { useBinderWantsActions } from "@/hooks/deck/useBinderWantsActions";
import { useDeckOptions } from "@/hooks/deck/useDeckOptions";
import { useDeckMutations } from "@/hooks/deck/useDeckMutations";
import DeckToolbarMoreMenu from "@/components/deck/editor/DeckToolbarMoreMenu";
import QuickAddCardDialog from "@/components/deck/editor/QuickAddCardDialog";
import ViewPrintingsDialog from "@/components/dialogs/cards/view-printings-dialog";
import { computeDeckSectionCounts } from "@/components/deck/editor/deck-section-counts";
import { deckSizeLabel as formatDeckSizeLabel } from "@/lib/deck/deck-size-label";
import { resolveDefaultDeckViewMode, type DeckViewMode } from "@/lib/deck/deckViewMode";
import { pitchSplit, playableCount } from "@/lib/deck/deck-lens";
import { cn } from "@/lib/utils";
import FindPanel, { type Active } from "./_components/FindPanel";
import DeckResultsTab from "@/components/deck/DeckResultsTab";
import DeckNotesTab from "@/components/deck/DeckNotesTab";
import DeckBulkImport from "@/components/deck/editor/DeckBulkImport";
import { useIsMobile } from "@/components/ui/use-mobile";
import DeckRightRail from "@/components/deck/editor/DeckRightRail";
import DeckTable from "./_components/DeckTable";
import type { DeckTableRow } from "@/lib/deck/deck-table";
import { applyHighlightEvent, type HighlightEvent, type HighlightFilter } from "@/lib/deck/highlight-filters";
import MatchesStrip from "./_components/MatchesStrip";
import BrewView, { BREW_DETAILS_SLOT } from "./_components/BrewView";
import RatiosSection from "./_components/RatiosSection";
import RatioCompare from "./_components/RatioCompare";
import PricesView from "./_components/PricesView";
import VersionsView from "./_components/VersionsView";
import VersionPicker from "./_components/VersionPicker";
import SaveVersionDialog from "./_components/SaveVersionDialog";
import TalisharVersionPicker from "./_components/TalisharVersionPicker";
import DeckHeader from "./_components/DeckHeader";
import { sanitizeRatios, type DeckRatio } from "@/lib/deck/ratios";
import { mainModeHref, resolveMainMode, resolveOpenVersion, versionHref, type MainMode } from "@/lib/deck/deck-page-url";
import { useDeckVersions } from "@/hooks/deck/useDeckVersions";
import { useVersionDeck } from "@/hooks/deck/useVersionDeck";
import { applyVersionToDeck, deckToVersionCards, versionFingerprint, workingCopyLabel, workingCopyState } from "@/lib/deck/deck-versions";
import { buildDeckExportText } from "@/lib/deck/deck-export-text";
import type { BrewFacets } from "@/lib/deck/brew";

// Phones only — desktop never downloads the classic page's bundle.
const ClassicDeckPage = dynamic(() => import("./deprecated/page"), {
  loading: () => <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-gray-400" aria-label="Loading deck" /></div>,
});

type PanelId = "find" | "stats";
const FIND_OPEN_KEY = "deck-find-panel-open";
type View = "table" | "cards" | "brew";
const VIEWS: View[] = ["table", "cards", "brew"];
const VIEW_LABEL: Record<View, string> = { table: "Table", cards: "Cards", brew: "Brew" };

type RailItem =
  | { kind: "panel"; id: PanelId; label: string; icon: ComponentType<{ className?: string }> }
  | { kind: "link"; href: string; label: string; icon: ComponentType<{ className?: string }> }
  /** Replaces the deck views in the main area (classic in-page tabs, e.g. Results). */
  | { kind: "main"; id: MainMode; label: string; icon: ComponentType<{ className?: string }> };

/**
 * /decks/[id]: the rail layout on desktop; on phones the classic deck page's
 * mobile experience (the same component as /decks/[id]/deprecated).
 * Waits for the viewport — useIsMobile reports false until it mounts — so
 * phones never flash the desktop layout.
 */
export default function DeckPageRoute() {
  const isMobile = useIsMobile();
  const [viewportResolved, setViewportResolved] = useState(false);
  useEffect(() => { setViewportResolved(true); }, []);
  if (!viewportResolved) {
    return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-gray-400" aria-label="Loading deck" /></div>;
  }
  return isMobile ? <ClassicDeckPage /> : <DeckV2Page />;
}

function DeckV2Page() {
  const params = useParams();
  const router = useRouter();
  const deckId = params.deckId as string;
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { state, handlers } = useDeckEditor(deckId);
  // The deck as it is saved — the working copy every edit goes to.
  const liveDeck = state.deck;
  // Add / remove / move / quantity — shared with the classic page.
  const mutations = useDeckMutations({ deckId, deck: liveDeck, refreshDeck: handlers.refreshDeck, applyDeck: handlers.applyDeck, refreshOwnership: handlers.refreshOwnership });

  // May this viewer edit the deck at all (owner or co-owner)?
  const isEditor = !!(user && liveDeck && (liveDeck.userId === user.id || (liveDeck.coOwners ?? []).includes(user.id)));
  const searchParams = useSearchParams();
  // A saved version picked in the header (?version=N, editors): every deck view
  // shows that list instead of the live deck, read-only, until "Current deck".
  const viewedVersion = isEditor ? resolveOpenVersion(searchParams.get("version")) : null;
  const viewingVersion = viewedVersion != null;
  const versionDeck = useVersionDeck(deckId, viewedVersion);
  // What the views show: the live deck, or the picked version in its place
  // (null while that version loads — never the live list under a version's name).
  const deck = useMemo(
    () => (!viewingVersion ? liveDeck : liveDeck && versionDeck.deck ? applyVersionToDeck(liveDeck, versionDeck.deck) : null),
    [viewingVersion, liveDeck, versionDeck.deck],
  );
  // Editing is for the live deck only — a saved version never changes.
  const canEdit = isEditor && !viewingVersion;
  // Every deck opens on its cards; the Find panel is a tool you open (below).
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [active, setActive] = useState<Active>(null);
  const [facets, setFacets] = useState<BrewFacets>({});
  const [kitId, setKitId] = useState("");

  // Saved ratios (decks.metadata.ratios): shown optimistically, reverted if the
  // save is refused. `compareId` = the ratio shown side by side above the deck.
  const [ratios, setRatios] = useState<DeckRatio[]>([]);
  const savedRatiosKey = JSON.stringify(state.deck?.metadata?.ratios ?? []);
  useEffect(() => { setRatios(sanitizeRatios(JSON.parse(savedRatiosKey)) ?? []); }, [savedRatiosKey]);
  const [compareId, setCompareId] = useState<string | null>(null);
  const compareRatio = ratios.find(r => r.id === compareId) ?? null;

  // Rail "Deck": open the Deck panel and start clean — highlight, Brew picks,
  // kit, ratio comparison, owned/unowned view and the Find box all reset
  // (pinned Find words stay; remounting the panel clears its box).
  const [findKey, setFindKey] = useState(0);
  // Main area: the deck views, or Results / Notes / Import list / Prices. Kept
  // in ?tab= (lib/deck/deck-page-url) so a view can be linked, survives a
  // refresh, and Back returns to the deck. /decks/[id]/notes redirects here.
  const mainMode = resolveMainMode(searchParams.get("tab"), isEditor, viewingVersion);
  const setMainMode = (mode: MainMode) => {
    if (mode === mainMode) return;
    window.history.pushState(null, "", mainModeHref(window.location.pathname, window.location.search, mode));
  };
  // Saved versions (editors): one list for the header's picker and the Versions
  // view. Picking one keeps the view that is open and swaps the list it shows.
  const versionList = useDeckVersions(deckId, isEditor);
  const viewedVersionInfo = viewingVersion ? versionList.versions?.find(v => v.versionNumber === viewedVersion) : undefined;
  const setViewedVersion = (versionNumber: number | null) => {
    window.history.pushState(null, "", versionHref(window.location.pathname, window.location.search, versionNumber));
  };
  // Which list Talishar imports for this deck (a saved version, or the deck itself).
  const chooseTalisharVersion = async (versionNumber: number | null) => {
    const res = await decksClient.setTalisharVersion(deckId, versionNumber);
    if (!res.success) {
      toast({ title: "Couldn't change the Talishar list", description: res.error, variant: "destructive" });
      return;
    }
    toast({
      title: "Talishar list changed",
      description: versionNumber == null ? "Talishar now imports the deck as it is." : `Talishar now imports version ${versionNumber}.`,
    });
    await handlers.refreshDeck();
  };
  // Where the deck's own list stands against its saved versions: the same as
  // one ("Version 2"), changed since one ("Version 2 · edited"), or neither.
  // Read from the optimistic deck so an edit flips it at once.
  const editingDeck = mutations.deck ?? liveDeck;
  const liveFingerprint = useMemo(() => (editingDeck ? versionFingerprint(deckToVersionCards(editingDeck)) : ""), [editingDeck]);
  const workingState = workingCopyState(versionList.versions ?? [], liveDeck?.workingFromVersion ?? null, liveFingerprint);
  const working = workingCopyLabel(workingState, versionList.versions ?? []);
  const nextVersionNumber = Math.max(0, ...(versionList.versions ?? []).map(v => v.versionNumber)) + 1;
  const [saveVersionOpen, setSaveVersionOpen] = useState(false);
  const goSaveVersion = () => setSaveVersionOpen(true);
  const saveVersion = async (label: string | undefined): Promise<string | null> => {
    const res = await decksClient.saveDeckVersion(deckId, label);
    if (!res.success) return res.error || "Could not save a version.";
    const { version, created } = res.data;
    toast({
      title: created ? `Saved as version ${version.versionNumber}` : `Already saved as version ${version.versionNumber}`,
      description: created ? "Keep editing — the page tells you when there are changes to save." : "This list is the same as that version, so nothing new was saved.",
    });
    await Promise.all([versionList.reload(), handlers.refreshDeck()]);
    return null;
  };
  // "Update version N": overwrite the version being edited with these cards —
  // whatever plays it (Talishar) gets the new list, no new number.
  const [updatingVersion, setUpdatingVersion] = useState(false);
  const updateVersion = async (versionNumber: number) => {
    setUpdatingVersion(true);
    const res = await decksClient.updateDeckVersion(deckId, versionNumber);
    if (!res.success) {
      setUpdatingVersion(false);
      toast({ title: `Couldn't update version ${versionNumber}`, description: res.error, variant: "destructive" });
      return;
    }
    await Promise.all([versionList.reload(), handlers.refreshDeck()]);
    setUpdatingVersion(false);
    toast({
      title: `Version ${versionNumber} updated`,
      description: liveDeck?.talisharVersion === versionNumber
        ? "Talishar plays this version, so it now gets this list."
        : "It now holds the cards you see.",
    });
  };
  // "Edit this version": its cards become the deck's (unsaved changes are
  // saved as a version first, server side), then the page shows the deck.
  const [startingEdit, setStartingEdit] = useState(false);
  const editFromVersion = async (versionNumber: number) => {
    if (workingState.kind === "saved" && workingState.versionNumber === versionNumber) {
      setViewedVersion(null);
      return;
    }
    setStartingEdit(true);
    const res = await decksClient.editFromDeckVersion(deckId, versionNumber);
    if (!res.success) {
      setStartingEdit(false);
      toast({ title: `Couldn't open version ${versionNumber} for editing`, description: res.error, variant: "destructive" });
      return;
    }
    await Promise.all([versionList.reload(), handlers.refreshDeck()]);
    setStartingEdit(false);
    setViewedVersion(null);
    const { savedFirst, missing } = res.data;
    toast({
      title: `Now editing from version ${versionNumber}`,
      description: [
        savedFirst ? `Your unsaved changes were kept as version ${savedFirst.versionNumber}.` : null,
        missing.length > 0 ? `Left out (no longer in the card database): ${missing.join(", ")}.` : null,
        "Change cards, then Save as a new version.",
      ].filter(Boolean).join(" "),
    });
  };
  // The side panels (Find, Stats) describe the deck views only; the pick is
  // kept while another main view shows, so coming back restores it.
  const visiblePanel = mainMode === "deck" ? panel : null;
  // The Find panel starts closed (the deck gets the full width) and a browser
  // that opened it gets it open next time. Below 1200px the rail + panel leave
  // too little room for the cards, so it always starts closed there.
  // "Deck" while the panel is open with nothing highlighted collapses it.
  useEffect(() => {
    let open = false;
    try { open = localStorage.getItem(FIND_OPEN_KEY) === "1"; } catch { /* storage blocked */ }
    if (open && window.innerWidth >= 1200) setPanel(p => p ?? "find");
  }, []);
  const rememberFindOpen = (open: boolean) => {
    try {
      if (open) localStorage.setItem(FIND_OPEN_KEY, "1");
      else localStorage.removeItem(FIND_OPEN_KEY);
    } catch { /* storage blocked — this visit only */ }
  };
  // The panel's own Hide button: closes it and keeps every filter as it is.
  const hidePanel = () => {
    if (panel === "find") rememberFindOpen(false);
    setPanel(null);
  };
  const onDeckRail = () => {
    const collapse = visiblePanel === "find" && active === null;
    rememberFindOpen(!collapse);
    if (collapse) setPanel(null);
    // Hidden with its filters kept (the panel's Hide): just show it again.
    else if (mainMode === "deck" && panel === null) setPanel("find");
    else resetToDeck();
  };
  const resetToDeck = () => {
    setMainMode("deck");
    setPanel("find");
    setActive(null);
    setFacets({});
    setKitId("");
    setCompareId(null);
    setFindKey(k => k + 1);
    window.dispatchEvent(new CustomEvent("deck-highlight-clear"));
    window.dispatchEvent(new CustomEvent("deck-ownership-filter", { detail: { filter: "all", setExplicit: true } }));
  };
  // Cards (the classic card views) or Table (one spreadsheet, matches lifted
  // to the top). Every visit opens on Cards — by owner call, the pick is not
  // remembered (the /v2 trial's saved "deckV2View" key is ignored).
  const [view, setView] = useState<View>("cards");
  // Brew is mounted on first use and then kept (hidden) while Table / Cards
  // show, so coming back is instant — no second search or starter-kit fetch.
  const [brewOpened, setBrewOpened] = useState(false);
  const chooseView = (v: View) => {
    if (v === "brew") setBrewOpened(true);
    setView(v);
  };
  // The card views only hear highlight events while mounted — replay the active
  // one when they appear (child listeners attach before this parent effect runs).
  useEffect(() => {
    if (view !== "cards") return;
    if (!active) {
      // Cmd+K filters set while the Table showed: hand them to the grid (additive
      // re-dispatch is idempotent for the mirror above).
      for (const f of hudFilters) window.dispatchEvent(new CustomEvent("deck-highlight-filter", { detail: { ...f, additive: true, source: "replay" } }));
      return;
    }
    window.dispatchEvent(new CustomEvent("deck-highlight-clear"));
    window.dispatchEvent(new CustomEvent("deck-highlight-filter", { detail: { ...active, source: "panel" } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replay on view switch only
  }, [view]);
  const [addTarget, setAddTarget] = useState<DeckCategory | null>(null);

  // Deck Tools HUD (Cmd/Ctrl+K) — the classic page's chords, overlay and
  // ownership views, shared via useDeckCommandHud. 9 / 8 / 7 inside it open the
  // card search for main deck / inventory / bench.
  // A highlight not from the Deck panel (a Cmd+K chord) takes over: the panel
  // row lets go, so the grid shows the full-screen overlay for it.
  // It's also mirrored here (same rules as the grid, lib/deck/highlight-filters)
  // so the Table view can lift Cmd+K matches too.
  const [hudFilters, setHudFilters] = useState<HighlightFilter[]>([]);
  useEffect(() => {
    const onFilter = (e: Event) => {
      const detail = (e as CustomEvent<HighlightEvent & { source?: string }>).detail;
      if (detail?.source === "panel") return;
      setActive(null);
      setHudFilters(prev => applyHighlightEvent(prev, detail));
    };
    const onClear = () => setHudFilters([]);
    window.addEventListener("deck-highlight-filter", onFilter);
    window.addEventListener("deck-highlight-clear", onClear);
    return () => {
      window.removeEventListener("deck-highlight-filter", onFilter);
      window.removeEventListener("deck-highlight-clear", onClear);
    };
  }, []);

  const { chordMode, setChordMode, hud: commandHud } = useDeckCommandHud({
    deck: deck ?? null,
    deckId,
    canEdit,
    openQuickAdd: t => { if (canEdit) setAddTarget(t.category); },
  });

  // Binders + add-to-binder / add-to-wants for the card grid (collector mode) —
  // shared with the classic page.
  const { binders, selectedBinderId, handleBinderChange, handleAddToBinder, handleAddToWants } =
    useBinderWantsActions({ user, refreshDeck: handlers.refreshDeck, refreshWants: handlers.refreshWants });

  // Options menu (the classic page's "More": copy/export, export image, stream
  // overlay, settings, owned printings, language) + its dialogs — shared hook.
  // (Its dialogs — settings, owned printings, language — act on the live deck.)
  const isOwner = !!(user && liveDeck && liveDeck.userId === user.id);
  const options = useDeckOptions({ deck: liveDeck ?? null, deckId, canEdit: isEditor, isOwner, refreshDeck: handlers.refreshDeck });

  // A bare "+" (outside a text box, HUD closed) opens the card search for the main deck.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (chordMode || addTarget || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.key === "+" && !typing && canEdit) {
        e.preventDefault();
        setAddTarget("maindeck");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chordMode, addTarget, canEdit]);

  const [swapTarget, setSwapTarget] = useState<SwapTarget | null>(null);

  // Same visibility rule as the classic page: a private deck the viewer can't
  // edit falls through to the read-only analyze view.
  useEffect(() => {
    if (authLoading || state.deckLoading || !liveDeck) return;
    if (!isEditor && !liveDeck.isPublic) router.replace(`/decks/${deckId}/analyze`);
  }, [authLoading, state.deckLoading, liveDeck, isEditor, deckId, router]);

  const fail = (title: string, description?: string) => toast({ title, description, variant: "destructive" });

  const addPrinting = async (printing: { printing_id: string }, quantity: number) => {
    if (!addTarget) return;
    // A rejected add (legality, copy cap) throws so the dialog reports it.
    const outcome = await mutations.add(printing.printing_id, addTarget, quantity);
    if (!outcome.ok) throw new Error(outcome.error);
  };

  // Replace the deck's saved ratios; optimistic, reverted (with a toast) on failure.
  const saveRatios = async (next: DeckRatio[]) => {
    const previous = ratios;
    setRatios(next);
    if (compareId && !next.some(r => r.id === compareId)) setCompareId(null);
    try {
      const res = await fetch(`/api/decks/${deckId}/ratios`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ratios: next }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Could not save ratios");
    } catch (e) {
      setRatios(previous);
      fail("Couldn't save ratios", e instanceof Error ? e.message : undefined);
    }
  };

  // Classic right rail (hover preview + owned progress) beside the card grid,
  // only in the grid's Tiles / Game modes.
  const [gridMode, setGridMode] = useState<DeckViewMode>("tile");
  const [hoveredCard, setHoveredCard] = useState<ComponentProps<typeof DeckRightRail>["hoveredCard"]>(null);
  const railCounts = useMemo(() => {
    let owned = 0, total = 0;
    for (const c of [...(deck?.maindeck ?? []), ...(deck?.equipment ?? []), ...(deck?.inventory ?? [])]) {
      const qty = c.quantity ?? 1;
      total += qty;
      owned += Math.min(qty, state.ownershipMap.get(c.printingId)?.owned ?? 0);
    }
    return { owned, total };
  }, [deck, state.ownershipMap]);
  const hoveredOwnership = hoveredCard?.printingId ? state.ownershipMap.get(hoveredCard.printingId) : null;

  // Paste-a-decklist import (shared DeckBulkImport): search the pasted list,
  // stage results, then save the staged cards to the deck.
  const [searchFormOpen, setSearchFormOpen] = useState(true);
  const [importPrintingId, setImportPrintingId] = useState<string | null>(null);
  const importInstance = state.bulkResults.find(c => c.instanceId === importPrintingId);
  const stagedCount = state.bulkResults.filter(c => c.isStaged).reduce((n, c) => n + c.quantity, 0);
  const handleImportSearch = async (e: React.FormEvent) => {
    await handlers.handleBulkSearch(e);
    setSearchFormOpen(false);
  };

  // Copy someone else's deck into your own (signed-out → sign in first), then
  // open the copy.
  const [copying, setCopying] = useState(false);
  const copyDeck = async () => {
    if (!deck) return;
    if (!user) { router.push(`/auth/signin?callbackUrl=/decks/${deckId}`); return; }
    setCopying(true);
    const result = await decksClient.copyDeck(deckId, `Copy of ${deck.name}`);
    setCopying(false);
    if (!result.success) { fail("Error", result.error || "Failed to copy deck."); return; }
    toast({ title: "Deck copied", description: "Copied to your decks." });
    router.push(`/decks/${result.data.publicId}`);
  };

  // One copy more or fewer of a deck row (Table +/-, tile +/-, Brew undo).
  const bumpQty = (printingId: string, category: DeckCategory, delta: 1 | -1) => {
    const rows = (mutations.deck?.[category as keyof typeof deck] as Array<{ printingId: string; quantity?: number }> | undefined) ?? [];
    const current = rows.find(c => c.printingId === printingId)?.quantity ?? 0;
    return mutations.setQuantity(printingId, category, Math.max(0, current + delta));
  };

  // Table: move a whole row (every printing of the card in that zone) to another zone.
  const moveRow = async (row: DeckTableRow, to: DeckCategory) => {
    const entries = ((mutations.deck?.[row.zone as keyof typeof deck] as Array<{ printingId: string; quantity?: number }> | undefined) ?? [])
      .filter(c => row.printingIds.includes(c.printingId));
    for (const c of entries) await mutations.move(c.printingId, row.zone, to, c.quantity ?? 1);
  };

  const swapPrinting = async (newPrinting: { printing_id: string }) => {
    if (!swapTarget) return;
    const result = await decksClient.swapPrinting(deckId, swapTarget.printingId, newPrinting.printing_id, swapTarget.category);
    if (result.success) toast({ title: "Printing swapped" });
    else fail("Swap failed", result.error);
    setSwapTarget(null);
    await handlers.refreshDeck();
  };

  // Order: the deck and its panels, then the views that replace it in place.
  // After a gap come the things that are not a view of this page: the two
  // links that open another page, and (rendered below) the Tools HUD.
  const rail: Array<RailItem & { gap?: boolean }> = [
    { kind: "panel", id: "find", label: "Deck", icon: Search },
    { kind: "panel", id: "stats", label: "Stats", icon: BarChart3 },
    { kind: "main", id: "prices", label: "Prices", icon: DollarSign },
    // Import list adds cards to the live deck, so it steps aside while a version shows.
    ...(canEdit ? [{ kind: "main" as const, id: "import" as const, label: "Import list", icon: ClipboardList }] : []),
    ...(isEditor ? [{ kind: "main" as const, id: "results" as const, label: "Results", icon: Trophy }] : []),
    ...(isEditor ? [{ kind: "main" as const, id: "notes" as const, label: "Notes", icon: FileText }] : []),
    ...(isEditor ? [{ kind: "main" as const, id: "versions" as const, label: "Versions", icon: History }] : []),
    { kind: "link", href: `/decks/${deckId}/matchups`, label: "Matchups", icon: Swords, gap: true },
    { kind: "link", href: `/decks/${deckId}/present`, label: "Present", icon: Tv },
  ];

  if (state.deckLoading || authLoading) {
    return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-gray-400" aria-label="Loading deck" /></div>;
  }
  if (!liveDeck) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-red-500" aria-hidden />
        <p className="mt-3 text-gray-700 dark:text-gray-300">{state.error || "Deck not found."}</p>
      </div>
    );
  }
  // A version is picked and still loading (or could not be loaded).
  if (!deck) {
    if (!versionDeck.error) {
      return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-gray-400" aria-label={`Loading version ${viewedVersion}`} /></div>;
    }
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-red-500" aria-hidden />
        <p role="alert" className="mt-3 text-gray-700 dark:text-gray-300">Version {viewedVersion} could not be opened. {versionDeck.error}</p>
        <button
          type="button"
          onClick={() => setViewedVersion(null)}
          className="mt-4 rounded-sm border border-gray-400 bg-gray-100 px-3 py-1 text-sm text-gray-900 hover:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
        >
          Back to current deck
        </button>
      </div>
    );
  }

  // On its way to /analyze (effect above) — don't paint the deck page first.
  if (!isEditor && !liveDeck.isPublic) return null;

  const heroName = deck.heroName || deck.hero?.[0]?.printingDetails?.display_name;

  // The Options menu shows twice — the rail's bottom item and the kebab in the
  // header's top right — with the same items.
  // While a version shows, Copy list / Export give THAT list (the hook's own
  // handlers read the live deck).
  const copyVersionList = () => {
    navigator.clipboard.writeText(buildDeckExportText(deck)).then(() => {
      toast({ title: "Copied!", description: `Version ${viewedVersion} list copied to clipboard.` });
    });
  };
  const exportVersionList = () => {
    const url = URL.createObjectURL(new Blob([buildDeckExportText(deck)], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${deck.name || "deck"} - version ${viewedVersion}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const optionsMenu = {
    isOwner,
    onCopyList: viewingVersion ? copyVersionList : options.handleCopyList,
    onExport: viewingVersion ? exportVersionList : options.handleExportList,
    onExportImage: () => options.setExportImageOpen(true),
    onPresent: () => router.push(`/decks/${deckId}/present`),
    onStickers: () => router.push(`/decks/${deckId}/stickers`),
    onSettings: () => options.setSettingsOpen(true),
    onUpdateOwnedPrintings: canEdit ? options.handleUpgradePrintings : undefined,
    onConvertLanguage: canEdit ? options.handleConvertLanguage : undefined,
    onStreamOverlay: isEditor ? () => options.setStreamOverlayOpen(true) : undefined,
  };

  return (
    <div className="bg-gray-50 dark:bg-gray-900 min-h-[calc(100vh-4rem)]">
      <div className="flex">
        {/* Rail */}
        <nav aria-label="Deck tools" className="sticky top-16 flex h-[calc(100vh-4rem)] w-20 shrink-0 flex-col items-stretch border-r border-gray-300 bg-gray-50 dark:border-gray-800 dark:bg-gray-800">
          {rail.map(item => {
            const Icon = item.icon;
            const selected = (item.kind === "panel" && visiblePanel === item.id) || (item.kind === "main" && mainMode === item.id);
            const inner = (
              <>
                <Icon className="h-5 w-5" />
                <span className={cn("text-[11px] leading-tight text-center", selected && "font-semibold")}>{item.label}</span>
              </>
            );
            // Selected = white tab joined to the open panel (left bar + no right border), classic tab-strip style.
            const cls = cn(
              "flex w-full flex-col items-center gap-1 border-b border-l-[3px] border-b-gray-200 px-1 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:border-b-gray-800",
              item.gap && "mt-3 border-t border-t-gray-200 dark:border-t-gray-800",
              selected
                ? "-mr-px border-l-blue-600 bg-white text-gray-900 dark:bg-gray-900 dark:text-white"
                : "border-l-transparent text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700",
            );
            if (item.kind === "main") {
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setMainMode(selected ? "deck" : item.id)}
                  className={cls}
                >
                  {inner}
                </button>
              );
            }
            return item.kind === "panel" ? (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                // "Deck" is home base and a fresh start — every filter resets. Pressed
                // again with nothing highlighted, it collapses the panel instead.
                // Stats describes the deck, so it brings the deck views back with it.
                onClick={() => {
                  if (item.id === "find") { onDeckRail(); return; }
                  setMainMode("deck");
                  setPanel(selected ? null : item.id);
                }}
                className={cls}
              >
                {inner}
              </button>
            ) : (
              <Link key={item.href} href={item.href} className={cls}>{inner}</Link>
            );
          })}
          {/* Deck Tools HUD — same as Cmd/Ctrl+K */}
          <button
            type="button"
            onClick={() => setChordMode("select")}
            aria-label="Tools (Cmd+K)"
            className="flex w-full flex-col items-center gap-1 border-b border-l-[3px] border-b-gray-200 border-l-transparent px-1 py-3 text-gray-700 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:border-b-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
          >
            <Command className="h-5 w-5" />
            <span className="text-[11px] leading-tight text-center">Tools <span className="text-gray-500">⌘K</span></span>
          </button>
          <Link href={`/decks/${deckId}/deprecated`} className="mt-auto flex w-full flex-col items-center gap-1 border-t border-gray-200 px-1 py-3 text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-gray-700">
            <ArrowLeft className="h-5 w-5" />
            <span className="text-[11px] leading-tight">Classic view</span>
          </Link>
          {/* The classic page's "More" menu, at the very bottom (no Analyze on v2). */}
          <DeckToolbarMoreMenu
            {...optionsMenu}
            side="right"
            align="end"
            trigger={
              <button
                type="button"
                aria-label="Options"
                className="flex w-full flex-col items-center gap-1 border-t border-gray-200 px-1 py-3 text-gray-700 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:border-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
              >
                <MoreHorizontal className="h-5 w-5" aria-hidden />
                <span className="text-[11px] leading-tight">Options</span>
              </button>
            }
          />
        </nav>

        {/* Flyout panel */}
        {visiblePanel && (
          <aside aria-label="Deck tool panel" className="sticky top-16 h-[calc(100vh-4rem)] w-80 shrink-0 overflow-y-auto border-r border-gray-300 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-900">
            <button type="button" onClick={hidePanel} className="float-right text-xs text-blue-700 underline hover:no-underline dark:text-blue-400">Hide</button>
            {visiblePanel === "find" && (
              <FindPanel
                key={findKey}
                deck={deck} deckId={deckId} active={active} setActive={setActive}
                brewing={view === "brew"} facets={facets} setFacets={setFacets}
                onSaveRatio={canEdit ? (a, b) => saveRatios([...ratios, { id: `r-${Date.now().toString(36)}`, a: { kind: "text", value: a }, b: { kind: "text", value: b } }]) : undefined}
              />
            )}
            {visiblePanel === "stats" && (
              <StatsPanel deck={deck}>
                <RatiosSection
                  deck={deck}
                  ratios={ratios}
                  canEdit={canEdit}
                  activeId={compareId}
                  onCompare={r => {
                    if (compareId === r.id) { setCompareId(null); return; }
                    if (view === "brew") chooseView("cards"); // Brew has no deck cards to compare
                    setCompareId(r.id);
                  }}
                  onSave={saveRatios}
                />
              </StatsPanel>
            )}
          </aside>
        )}

        {/* Deck */}
        <main className="min-w-0 flex-1 px-6 py-5">
          <DeckHeader
            deck={deck}
            heroName={heroName}
            line={[heroName, deck.format, deckSizeLabel(deck)].filter(Boolean).join(" · ")}
            nameAddon={isEditor && (
              <>
                {/* Which list the page shows: the deck itself, or one of its saved
                    versions — on whatever view is open. */}
                <VersionPicker
                  versions={versionList.versions}
                  openVersion={viewedVersion}
                  working={working}
                  onCurrent={() => setViewedVersion(null)}
                  onOpen={setViewedVersion}
                  onSave={goSaveVersion}
                />
                {/* Changes no version holds yet: update the version they were made
                    on (Talishar follows it), or keep them as a new version. */}
                {!viewingVersion && working.edited && workingState.kind === "edited" && workingState.basedOn != null && (
                  <button
                    type="button"
                    onClick={() => updateVersion(workingState.basedOn!)}
                    disabled={updatingVersion}
                    className="inline-flex shrink-0 items-center rounded-sm bg-blue-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50"
                  >
                    {updatingVersion ? "Updating…" : `Update version ${workingState.basedOn}`}
                  </button>
                )}
                {!viewingVersion && working.edited && (
                  <button
                    type="button"
                    onClick={goSaveVersion}
                    className={workingState.kind === "edited" && workingState.basedOn != null
                      ? "inline-flex shrink-0 items-center rounded-sm border border-gray-400 bg-gray-100 px-2.5 py-1 text-sm text-gray-900 hover:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
                      : "inline-flex shrink-0 items-center rounded-sm bg-blue-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"}
                  >
                    {workingState.kind === "edited" && workingState.basedOn != null ? "Save as new version" : `Save as version ${nextVersionNumber}`}
                  </button>
                )}
                {/* Which list Talishar imports — its own setting, apart from what is viewed. */}
                <TalisharVersionPicker
                  versions={versionList.versions}
                  talisharVersion={liveDeck.talisharVersion ?? null}
                  hidden={liveDeck.availableOnTalishar === false}
                  onChange={chooseTalisharVersion}
                />
              </>
            )}
          >
            <div className="flex shrink-0 items-center gap-3 self-start text-sm">
              {/* Someone else's deck: read only, but you can take a copy (classic parity). */}
              {!isEditor && (
                <>
                  <span className="text-gray-600 dark:text-gray-400">Read only</span>
                  <button
                    type="button"
                    onClick={copyDeck}
                    disabled={copying}
                    className="rounded-sm border border-gray-400 bg-gray-100 px-3 py-1 text-gray-900 hover:bg-gray-200 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
                  >
                    {copying ? "Copying…" : "Copy deck"}
                  </button>
                </>
              )}
              {/* The same Options menu as the rail's bottom item, where the eye looks for it. */}
              <DeckToolbarMoreMenu
                {...optionsMenu}
                side="bottom"
                align="end"
                trigger={
                  <button
                    type="button"
                    aria-label="Deck options"
                    title="Options"
                    className="rounded-sm border border-gray-400 bg-gray-100 p-1.5 text-gray-900 hover:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
                  >
                    <MoreVertical className="h-5 w-5" aria-hidden />
                  </button>
                }
              />
            </div>
          </DeckHeader>
          {viewingVersion && (
            // Every view below shows this saved list, not the live deck.
            <div
              role="status"
              aria-label="Viewing a saved version"
              className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-blue-600 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-400 dark:bg-blue-950 dark:text-blue-100"
            >
              <p>
                <strong>Version {viewedVersion}</strong>
                {viewedVersionInfo?.label ? ` — ${viewedVersionInfo.label}` : ""}
                {viewedVersionInfo ? ` · ${viewedVersionInfo.updatedAt ? "updated" : "saved"} ${new Date(viewedVersionInfo.updatedAt ?? viewedVersionInfo.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}` : ""}
                . To change it, edit this version, then update it or save the result as a new version.
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewedVersion(null)}
                  className="rounded-sm border border-blue-700 bg-white px-3 py-1 font-medium text-blue-900 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-blue-300 dark:bg-blue-900 dark:text-blue-50 dark:hover:bg-blue-800"
                >
                  Back to my deck
                </button>
                <button
                  type="button"
                  onClick={() => editFromVersion(viewedVersion!)}
                  disabled={startingEdit}
                  className="rounded-sm bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50"
                >
                  {startingEdit ? "Opening…" : "Edit this version"}
                </button>
              </div>
            </div>
          )}
          {isEditor && (
            <SaveVersionDialog
              open={saveVersionOpen}
              onOpenChange={setSaveVersionOpen}
              nextNumber={nextVersionNumber}
              basedOn={workingState.kind === "edited" ? workingState.basedOn : null}
              onSave={saveVersion}
            />
          )}
          {mainMode === "import" ? (
            <section aria-label="Import list">
              <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
                Paste a decklist (one card per line, e.g. <code>3 Sink Below (blue)</code>), check the matches, stage them, then save.
              </p>
              {stagedCount > 0 && (
                <div className="mb-3 flex items-center justify-between border border-gray-300 bg-gray-100 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800">
                  <span>{stagedCount} {stagedCount === 1 ? "card" : "cards"} staged</span>
                  <button
                    type="button"
                    onClick={() => handlers.handleSaveToDeck()}
                    disabled={state.isSaving}
                    className="rounded-sm bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {state.isSaving ? "Saving…" : `Save ${stagedCount} Card(s) to Deck`}
                  </button>
                </div>
              )}
              <DeckBulkImport
                state={state}
                handlers={handlers}
                onSearch={handleImportSearch}
                searchFormOpen={searchFormOpen}
                setSearchFormOpen={setSearchFormOpen}
                onPrintingView={setImportPrintingId}
              />
            </section>
          ) : mainMode === "results" ? (
            <section aria-label="Results">
              <DeckResultsTab deckId={deckId} deck={liveDeck} />
            </section>
          ) : mainMode === "prices" ? (
            <section aria-label="Prices">
              <PricesView deckId={deckId} deck={deck} owned={state.cardOwnershipMap} />
            </section>
          ) : mainMode === "notes" ? (
            <section aria-label="Notes">
              <DeckNotesTab deckId={deckId} deck={liveDeck} />
            </section>
          ) : mainMode === "versions" ? (
            <section aria-label="Versions">
              <VersionsView deckId={deckId} deck={liveDeck} list={versionList} openNumber={viewedVersion} onOpen={setViewedVersion} />
            </section>
          ) : (
          <>
          <div className="mb-3 flex items-center gap-3">
          <div role="group" aria-label="Deck view" className="inline-flex overflow-hidden rounded-sm border border-gray-300 text-sm dark:border-gray-700">
            {VIEWS.map(v => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => chooseView(v)}
                className={cn(
                  "px-3 py-1 border-l border-gray-300 first:border-l-0 dark:border-gray-700",
                  view === v ? "bg-gray-200 font-semibold text-gray-900 dark:bg-gray-800 dark:text-white" : "bg-white text-gray-700 hover:bg-gray-50 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800",
                )}
              >
                {VIEW_LABEL[v]}
              </button>
            ))}
          </div>
          {/* The labelled way to add: opens the add dialog for the main deck (same
              as the + key). Brew is itself the add view, so it steps aside there. */}
          {canEdit && view !== "brew" && (
            <button
              type="button"
              onClick={() => setAddTarget("maindeck")}
              title="Add cards (+)"
              className="rounded-sm border border-gray-400 bg-gray-100 px-3 py-1 text-sm text-gray-900 hover:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
            >
              Add cards
            </button>
          )}
          </div>
          {compareRatio && view !== "brew" && (
            <RatioCompare deck={deck} ratio={compareRatio} style={view === "table" ? "list" : "tiles"} onClose={() => setCompareId(null)} />
          )}
          {brewOpened && (
            <div hidden={view !== "brew"}>
            <BrewView
              visible={view === "brew"}
              deck={deck}
              active={active}
              facets={facets}
              kitId={kitId}
              onKitChange={setKitId}
              canEdit={canEdit}
              onAdd={async (printingId, zone, quantity) => { await mutations.add(printingId, zone, quantity); }}
              onRemoveOne={(printingId, zone) => bumpQty(printingId, zone, -1)}
            />
            </div>
          )}
          {view === "brew" ? null : view === "table" ? (
            <DeckTable
              deck={viewingVersion ? deck : (mutations.deck ?? deck)}
              active={active}
              hudFilters={hudFilters}
              ownershipMap={state.ownershipMap}
              canEdit={canEdit}
              onChangeQty={bumpQty}
              onMove={moveRow}
            />
          ) : (
          <>
          {active && (
            <MatchesStrip
              deck={deck}
              active={active}
              onClear={() => { window.dispatchEvent(new CustomEvent("deck-highlight-clear")); setActive(null); }}
            />
          )}
          <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
          <DeckEditorListView
            deck={deck}
            ownershipMap={state.ownershipMap}
            cardOwnershipMap={state.cardOwnershipMap}
            wantsMap={state.wantsMap}
            canEdit={canEdit}
            defaultViewMode={resolveDefaultDeckViewMode(isEditor, false)}
            onSwap={setSwapTarget}
            onRemove={mutations.remove}
            onMove={mutations.move}
            onMoveSingle={(id, from, to) => mutations.move(id, from, to, 1)}
            onRemoveTile={(id, category) => bumpQty(id, category, -1)}
            onAddOneTile={(id, category) => bumpQty(id, category, 1)}
            onAddCard={category => setAddTarget(category)}
            // Card lightbox: swap 1..N copies to another printing (classic parity).
            onSwapCopies={async (oldPrintingId, newPrintingId, category, copies) => {
              const result = await decksClient.swapPrinting(deckId, oldPrintingId, newPrintingId, category, copies);
              await handlers.refreshDeck();
              if (!result.success) { fail("Could not change printing", result.error); return false; }
              toast({ title: "Printing updated", description: `${copies} ${copies === 1 ? "copy" : "copies"} moved to the selected printing.` });
              return true;
            }}
            // Panel-row highlights stay in place (the panel stays usable); Cmd+K
            // highlights get the classic full-screen focus overlay.
            inPlaceHighlight={!!active}
            onHighlightCleared={() => setActive(null)}
            binders={binders}
            selectedBinderId={selectedBinderId}
            onBinderChange={handleBinderChange}
            onAddToBinder={handleAddToBinder}
            onAddToWants={handleAddToWants}
            onViewModeChange={setGridMode}
            onCardHover={setHoveredCard}
          />
          </div>
          {gridMode !== "list" && (
            <DeckRightRail
              ownedCount={railCounts.owned}
              totalCount={railCounts.total}
              hoveredCard={hoveredCard && hoveredOwnership
                ? { ...hoveredCard, ownedInDeck: Math.min(hoveredOwnership.owned, hoveredOwnership.needed), neededInDeck: hoveredOwnership.needed }
                : hoveredCard}
            />
          )}
          </div>
          </>
          )}
          </>
          )}
        </main>

        {commandHud}
        {options.dialogs}

        {/* Right-hand column for Brew's card details (portalled in). Collapses to
            nothing while empty, so other views keep the full width. */}
        <div
          id={BREW_DETAILS_SLOT}
          className="sticky top-16 h-[calc(100vh-4rem)] w-80 shrink-0 overflow-y-auto border-l border-gray-300 bg-white empty:hidden dark:border-gray-800 dark:bg-gray-900"
        />
      </div>

      <QuickAddCardDialog
        open={!!addTarget}
        onOpenChange={isOpen => !isOpen && setAddTarget(null)}
        onAdd={addPrinting}
        targetCategory={addTarget ?? "maindeck"}
        deckFormat={deck.format}
        currentDeck={deck}
      />
      {/* Printing picker for a staged import row */}
      <ViewPrintingsDialog
        open={!!importPrintingId}
        onOpenChange={isOpen => !isOpen && setImportPrintingId(null)}
        cardName={importInstance?.selectedPrinting?.display_name || ""}
        cardUniqueId={importInstance?.card_unique_id || ""}
        currentPrintingId={importInstance?.selectedPrinting?.printing_id}
        onSelectPrinting={printing => {
          if (importInstance) handlers.updateCardPrinting(importInstance.instanceId, printing);
          setImportPrintingId(null);
        }}
      />
      <ViewPrintingsDialog
        open={!!swapTarget}
        onOpenChange={isOpen => !isOpen && setSwapTarget(null)}
        cardName={swapTarget?.cardName || ""}
        cardUniqueId={swapTarget?.cardUniqueId || ""}
        currentPrintingId={swapTarget?.printingId}
        onSelectPrinting={swapPrinting}
      />
    </div>
  );
}

// Header size: equipment & weapons, library and inventory, as the sections count them.
function deckSizeLabel(deck: NonNullable<ReturnType<typeof useDeckEditor>["state"]["deck"]>): string {
  const z = computeDeckSectionCounts(deck);
  return formatDeckSizeLabel({ equipment: z.weapon + z.equipment, library: z.maindeck, inventory: z.inventory });
}

const PANEL_H2 = "text-base font-semibold text-gray-900 dark:text-gray-100";
const PANEL_H3 = "mb-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300";

function StatsPanel({ deck, children }: { deck: NonNullable<ReturnType<typeof useDeckEditor>["state"]["deck"]>; children?: ReactNode }) {
  const split = useMemo(() => pitchSplit(deck), [deck]);
  const zones = useMemo(() => computeDeckSectionCounts(deck), [deck]);
  const rows: Array<[string, number | string, string?]> = [
    ["Red (1)", split.red, "bg-red-500"],
    ["Yellow (2)", split.yellow, "bg-yellow-400"],
    ["Blue (3)", split.blue, "bg-blue-500"],
    ...(split.none ? [["No pitch", split.none] as [string, number]] : []),
  ];
  const total = playableCount(deck);
  return (
    <div className="space-y-5 text-sm text-gray-800 dark:text-gray-200">
      <div>
        <h2 className={PANEL_H2}>Stats</h2>
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Main deck, equipment and inventory ({total} cards).</p>
      </div>
      <section className="space-y-2">
        <h3 className={PANEL_H3}>Pitch</h3>
        {rows.map(([label, n, color]) => (
          <div key={label} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
            <span className={cn("h-2.5 w-2.5 rounded-full", color ?? "bg-gray-400")} aria-hidden />
            <span className="flex-1">{label}</span>
            <span className="tabular-nums">{n}</span>
          </div>
        ))}
        {split.averageCost != null && (
          <p className="text-sm text-gray-700 dark:text-gray-300">Average cost <strong className="tabular-nums">{split.averageCost.toFixed(1)}</strong></p>
        )}
      </section>
      <section className="space-y-1 text-sm text-gray-800 dark:text-gray-200">
        <h3 className={PANEL_H3}>Zones</h3>
        {([["Weapons", zones.weapon], ["Equipment", zones.equipment], ["Main deck", zones.maindeck], ["Inventory", zones.inventory], ["Bench", zones.bench]] as const).map(([label, n]) => (
          <div key={label} className="flex justify-between"><span>{label}</span><span className="tabular-nums">{n}</span></div>
        ))}
      </section>
      {children}
    </div>
  );
}
