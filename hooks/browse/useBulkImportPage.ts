"use client";

import { useState, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useWantsAddTarget } from "@/hooks/useWantsAddTarget";
import { parseBulkInput } from '@/lib/browse/parsers/bulk-input-parser';
import { buildColorFallbackRetries, mergeColorFallbackResults } from '@/lib/browse/bulk-search-fallback';
import { buildBulkCardInstances, mergeBulkInstances, stageBulkInstance, buildCsvImportInstances, csvImportWants } from '@/lib/browse/group-bulk-results';
import { binderImportSummary } from '@/lib/browse/binder-import-summary';
import { getSetName } from "@/lib/fab-formatters";
import { bindersClient, wantsClient, searchClient, csvImportClient } from "@/lib/client";
import type { PrintCodeImportRow } from "@/lib/client/csv-import-client";
import type { BulkSearchCard } from "@/lib/client/search-client";

export function useBulkImportPage() {
  const { toast } = useToast();
  // Which wants list "To Wants" lands on (Main unless the user picked another)
  const { targetListId: wantsTargetListId, targetName: wantsTargetName } = useWantsAddTarget();
  const wantsUpdatedTitle = wantsTargetName ? `Added to ${wantsTargetName}` : "Wants List Updated!";
  const { user } = useAuth();
  
  const [bulkInput, setBulkInput] = useState("");
  const [bulkResults, setBulkResults] = useState<any[]>([]); 
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [binders, setBinders] = useState<any[]>([]);
  const [selectedBinderSlug, setSelectedBinderSlug] = useState<string>("");
  // Print-code CSV import: rows that need a look, and the file's wants.
  const [csvLoading, setCsvLoading] = useState(false);
  const [csvIssues, setCsvIssues] = useState<{ rows: PrintCodeImportRow[]; parseErrors: string[] } | null>(null);
  const [csvWants, setCsvWants] = useState<Array<{ printingId: string; quantity: number }>>([]);
  
  useEffect(() => {
    const fetchUserBinders = async () => {
      if (!user) { setBinders([]); return; }
      try {
        const result = await bindersClient.getUserBinders();
        if (result.success) {
          setBinders(result.data.binders || []);
          if (result.data.binders && result.data.binders.length > 0) {
            setSelectedBinderSlug(result.data.binders[0].slug);
          }
        } else {
          throw new Error(result.error || "Failed to fetch binders");
        }
      } catch (err) { console.error("Error fetching binders:", err); setBinders([]); }
    };
    fetchUserBinders();
  }, [user]);

  // Core search pipeline over an explicit input string. The form submit path
  // wraps this with state.bulkInput; the /browse URL prefill calls it directly
  // with synthesized text and stages everything it finds.
  const runBulkSearch = async (
    input: string,
    opts: { stageAll?: boolean; quiet?: boolean } = {},
  ): Promise<boolean> => {
    setLoading(true);
    setError(null);

    try {
      const parsedCards = parseBulkInput(input, 'cardlist');
      if (parsedCards.length === 0) throw new Error("Input is empty or could not be parsed.");

      // Single request + single DB query for all cards
      const bulkCards: BulkSearchCard[] = parsedCards.map(card => ({
        name: card.name,
        color: card.color || undefined,
        exact: !card.isPartialMatch,
        isPartialMatch: card.isPartialMatch,
        foiling: card.foiling || undefined,
        set: card.set || undefined,
        edition: card.edition || undefined,
        collectorNumber: card.collectorNumber || undefined,
      }));

      const bulkResponse = await searchClient.bulkSearchByNames(bulkCards);
      if (!bulkResponse.success) throw new Error(bulkResponse.error || "Bulk search failed.");

      let results = bulkResponse.data.results;

      // Retry any zero-result card whose name had a loose color word stripped
      // (e.g. "Deep Blue" → searched as "deep" + blue pitch). Re-search by full
      // name with no color filter so pitchless cards aren't excluded.
      const fallbackRetries = buildColorFallbackRetries(parsedCards, results);
      if (fallbackRetries.length > 0) {
        const retryResponse = await searchClient.bulkSearchByNames(fallbackRetries.map(r => r.card));
        if (retryResponse.success) {
          results = mergeColorFallbackResults(results, fallbackRetries, retryResponse.data.results);
        }
      }

      // Collector-number lines key by card + set number so "2 WTR001" and
      // "1 1HP001" (same card) stay separate rows; name lines key by card.
      const newCardInstances = buildBulkCardInstances(parsedCards, results, { stageAll: opts.stageAll });
      if (newCardInstances.length === 0) throw new Error("No cards found for your query.");

      // Always appends — a repeated search adds a new row so the second pass
      // can pick a different foiling; same-printing rows fold together on stage.
      const { results: nextResults, addedCount } = mergeBulkInstances(bulkResults, newCardInstances);
      setBulkResults(nextResults);

      if (!opts.quiet) {
        toast({ title: "Search Complete", description: `${addedCount} card(s) added to the results.` });
      }
      return true;

    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
      setError(errorMessage);
      if (!opts.quiet) {
        toast({ title: "Search Error", description: errorMessage, variant: "destructive" });
      }
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleBulkSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await runBulkSearch(bulkInput);
    if (ok) setBulkInput(""); // Clear input for the next search
  };

  // Print-code CSV (partner exports, e.g. Nanza). Sure rows arrive staged on
  // their exact printing; not-sure rows arrive unstaged for the user to check.
  const handleCsvUpload = async (file: File) => {
    setCsvLoading(true);
    setError(null);
    try {
      const res = await csvImportClient.resolvePrintCodeCsv(file);
      if (!res.success) throw new Error(res.error || "Couldn't read the CSV.");
      const { rows, parseErrors } = res.data;

      const instances = buildCsvImportInstances(rows);
      setBulkResults(current => mergeBulkInstances(current, instances).results);
      setCsvWants(csvImportWants(rows));
      const issues = rows.filter(r => r.status !== 'ok');
      setCsvIssues(issues.length > 0 || parseErrors.length > 0 ? { rows: issues, parseErrors } : null);

      const ok = rows.filter(r => r.status === 'ok').length;
      toast({
        title: "CSV read",
        description: `${ok} of ${rows.length + parseErrors.length} row(s) matched a printing${issues.length + parseErrors.length > 0 ? ` — ${issues.length + parseErrors.length} need a look` : ''}.`,
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
      setError(errorMessage);
      toast({ title: "CSV Error", description: errorMessage, variant: "destructive" });
    } finally {
      setCsvLoading(false);
    }
  };

  const handleAddCsvWants = async () => {
    if (csvWants.length === 0) return;
    setIsImporting(true);
    try {
      const result = await wantsClient.bulkAddWants(
        csvWants.map(w => ({ printingId: w.printingId, quantity: w.quantity, priority: 'medium' as const, wantsListId: wantsTargetListId })),
      );
      if (!result.success) throw new Error(result.error || "Failed to add to wants list.");
      toast({ title: wantsUpdatedTitle, description: `${csvWants.length} card(s) from the CSV.` });
      setCsvWants([]);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
      toast({ title: "Wants List Error", description: errorMessage, variant: "destructive" });
    } finally {
      setIsImporting(false);
    }
  };

  const handleCreateBinder = async (name: string, slug: string, visibility: any) => {
    if (!user) { toast({ title: "Login Required", variant: "destructive" }); return; }
    try {
      const result = await bindersClient.createBinder({ name, slug, visibility });
      if (result.success) {
        const newBinder = result.data;
        setBinders(current => [...current, newBinder]);
        setSelectedBinderSlug(newBinder.slug);
        toast({ title: "Binder Created!", description: `"${name}" has been added.` });
      } else {
        throw new Error(result.error || "Failed to create binder");
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
      toast({ title: "Creation Error", description: errorMessage, variant: "destructive" });
    }
  };
  
  const handleAddToBinder = async () => {
    const stagedCards = bulkResults.filter(c => c.isStaged);
    if (stagedCards.length === 0 || !selectedBinderSlug) {
      toast({ title: "No Staged Cards", description: "Stage cards using the button on the card tiles first.", variant: "destructive"});
      return;
    }

    setIsImporting(true);
    try {
      const selectedBinder = binders.find(b => b.slug === selectedBinderSlug);
      if (!selectedBinder) {
        throw new Error("Selected binder not found");
      }

      const cardsPayload = stagedCards.map(instance => ({
        printingId: instance.selectedPrinting.printing_id,
        quantity: instance.quantity,
        forTrade: instance.forTrade,
        condition: instance.condition ?? 'NM',
        notes: ''
      }));

      const result = await bindersClient.addCardsToBinder(selectedBinder._id, cardsPayload);

      if (result.success) {
        toast({
          title: "Import Successful!",
          description: binderImportSummary(result.data)
        });
        setBulkResults(current => current.filter(c => !c.isStaged));
      } else {
        throw new Error(result.error || "Failed to add cards.");
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
      toast({ title: "Import Error", description: errorMessage, variant: "destructive" });
    } finally {
      setIsImporting(false);
    }
  };

  const handleAddToWants = async () => {
    const stagedCards = bulkResults.filter(c => c.isStaged);
    if (stagedCards.length === 0) {
      toast({ title: "No Staged Cards", description: "Stage cards using the button on the card tiles first.", variant: "destructive"});
      return;
    }
    setIsImporting(true);
    try {
      const itemsPayload = stagedCards.map(instance => ({
        printingId: instance.selectedPrinting.printing_id,
        quantity: instance.quantity,
        priority: 'medium' as const,
        wantsListId: wantsTargetListId,
      }));

      const result = await wantsClient.bulkAddWants(itemsPayload);

      if (result.success) {
        toast({ title: wantsUpdatedTitle });
        setBulkResults(current => current.filter(c => !c.isStaged));
      } else {
        throw new Error(result.error || "Failed to add to wants list.");
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
      toast({ title: "Wants List Error", description: errorMessage, variant: "destructive" });
    } finally {
      setIsImporting(false);
    }
  };

  // Staging a row whose printing is already staged folds the quantities together.
  const toggleStagedStatus = (instanceId: string) => {
    setBulkResults(current => stageBulkInstance(current, instanceId));
  };
  
  const clearStaged = () => {
    setBulkResults(current => current.map(card => ({ ...card, isStaged: false })));
    toast({ title: "Import List Cleared" });
  };
  
  const updateCardQuantity = (instanceId: string, newQuantity: number) => { setBulkResults(current => current.map(card => card.instanceId === instanceId ? { ...card, quantity: Math.max(1, newQuantity) } : card)); };
  const toggleForTrade = (instanceId: string) => { setBulkResults(current => current.map(card => card.instanceId === instanceId ? { ...card, forTrade: !card.forTrade } : card)); };

  const setAllStagedForTrade = (value: boolean) => {
    const stagedCount = bulkResults.filter(c => c.isStaged).length;

    setBulkResults(current =>
      current.map(card =>
        card.isStaged ? { ...card, forTrade: value } : card
      )
    );

    toast({
      title: value ? "Marked All For Trade" : "Marked All Not For Trade",
      description: `${stagedCount} staged card(s) updated.`
    });
  };

  const removeCard = (instanceId: string) => { setBulkResults(current => current.filter(card => card.instanceId !== instanceId)); toast({ title: "Card Removed" }); };
  
  const duplicateCard = (instanceId: string): any | null => { 
    let newInstance: any|null=null; 
    setBulkResults(current => {
      const cardToDuplicate = current.find(c => c.instanceId === instanceId);
      if (!cardToDuplicate) return current;
      
      newInstance = {
        ...cardToDuplicate,
        instanceId: `${cardToDuplicate.card_unique_id}-${Date.now()}-${Math.random()}`, // Ensure new unique instanceId
        quantity: 1, // Start duplicate with quantity 1
        isStaged: false, // Duplicates should not be staged by default
      };
      
      const insertIndex = current.findIndex(c => c.instanceId === instanceId);
      const newResults = [...current];
      // Insert the new instance right after the original
      newResults.splice(insertIndex + 1, 0, newInstance);
      return newResults;
    }); 
    toast({title:"Card Duplicated",description:"Select a different printing for the new copy if needed."}); 
    return newInstance; 
  };

  const updateCardPrinting = (instanceId: string, newPrinting: any) => { 
    setBulkResults(current => current.map(card => {
      if (card.instanceId === instanceId) {
        return { ...card, selectedPrinting: newPrinting };
      }
      return card;
    })); 
    toast({title:"Printing Updated",description:`Switched to ${getSetName(newPrinting.set||newPrinting.set_id)}.`}); 
  };

  return {
    state: {
      bulkInput, bulkResults, loading, error, isImporting,
      binders,
      selectedBinderSlug,
      csvLoading, csvIssues, csvWants,
    },
    handlers: {
      setBulkInput, handleBulkSearch, runBulkSearch, updateCardPrinting,
      updateCardQuantity, toggleForTrade, removeCard, duplicateCard,
      handleAddToBinder, handleAddToWants,
      setSelectedBinderSlug,
      handleCreateBinder,
      toggleStagedStatus,
      clearStaged,
      setAllStagedForTrade,
      handleCsvUpload, handleAddCsvWants,
      dismissCsvIssues: () => setCsvIssues(null),
    }
  };
}

// "use client";

// import { useState, useEffect } from "react";
// import { useToast } from "@/hooks/use-toast";
// import { useAuth } from "@/contexts/AuthContext"; 
// import { parseBulkInput } from '@/lib/browse/parsers/bulk-input-parser';
// import { selectDefaultPrinting } from '@/lib/browse/utils';
// import { getSetName } from "@/lib/fab-formatters";

// const groupPrintingsByCard = (printings: any[], key: string) => {
//   if (!printings || printings.length === 0) return new Map();
//   const cardMap = new Map<string, any[]>();
//   printings.forEach(p => {
//     const groupKey = p[key];
//     if (groupKey) {
//       if (!cardMap.has(groupKey)) cardMap.set(groupKey, []);
//       cardMap.get(groupKey)!.push(p);
//     }
//   });
//   return cardMap;
// };

// export function useBulkImportPage() {
//   const { toast } = useToast();
//   const { user } = useAuth();
  
//   const [bulkInput, setBulkInput] = useState("");
//   const [bulkResults, setBulkResults] = useState<any[]>([]); 
//   const [loading, setLoading] = useState(false);
//   const [error, setError] = useState<string | null>(null);
//   const [isImporting, setIsImporting] = useState(false);
//   const [binders, setBinders] = useState<any[]>([]);
//   const [selectedBinderSlug, setSelectedBinderSlug] = useState<string>("");
  
//   useEffect(() => {
//     const fetchUserBinders = async () => {
//       if (!user) { setBinders([]); return; }
//       try {
//         const response = await fetch(`/api/users/${user.id}/binders/summary`);
//         if (!response.ok) throw new Error("Failed to fetch binders");
//         const data = await response.json();
//         setBinders(data.binders || []);
//         if (data.binders && data.binders.length > 0) {
//           setSelectedBinderSlug(data.binders[0].slug);
//         }
//       } catch (err) { console.error("Error fetching binders:", err); setBinders([]); }
//     };
//     fetchUserBinders();
//   }, [user]);

//   const handleBulkSearch = async (e: React.FormEvent) => {
//     e.preventDefault();
//     setLoading(true);
//     setError(null);

//     try {
//       const parsedCards = parseBulkInput(bulkInput, 'cardlist');
//       if (parsedCards.length === 0) throw new Error("Input is empty or could not be parsed.");

//       const apiCallPromises = parsedCards.map(card => {
//         const filters: any = { name: card.name };
//         if (!card.isPartialMatch) {
//           filters.exact = true;
//         }
//         if (card.color) {
//           filters.color = card.color;
//         }
//         const options = { limit: 50, show: 'browse_bulk' as const };
//         return fetch(`/api/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filters, options }) })
//           .then(res => res.ok ? res.json() : { success: false });
//       });

//       const allResponses = await Promise.all(apiCallPromises);
//       const allPrintings: any[] = [];
//       allResponses.forEach((response, index) => {
//         if (response.success && response.data?.printings) {
//           const originalCard = parsedCards[index];
//           const printingsWithQuantity = response.data.printings.map((p: any) => ({ ...p, importQuantity: originalCard.quantity }));
//           allPrintings.push(...printingsWithQuantity);
//         }
//       });
      
//       if (allPrintings.length === 0) throw new Error("No cards found for your query.");

//       const groupedByCard = groupPrintingsByCard(allPrintings, 'card_unique_id');
      
//       const newCardInstances = Array.from(groupedByCard.entries()).map(([cardUniqueId, printings]) => ({
//         instanceId: `${cardUniqueId}-${Date.now()}-${Math.random()}`,
//         card_unique_id: cardUniqueId,
//         selectedPrinting: selectDefaultPrinting({ printings }),
//         quantity: printings[0].importQuantity,
//         forTrade: true,
//         allPrintings: printings,
//         isStaged: false, // Default to NOT being in the sidebar
//       }));

//       let addedCount = 0;
//       let updatedCount = 0;

//       setBulkResults(currentResults => {
//         const newCardUniqueIds = new Set(newCardInstances.map(c => c.card_unique_id));
        
//         // Keep all existing staged cards
//         const existingStagedCards = currentResults.filter(card => card.isStaged);

//         // Filter out non-staged cards that will be explicitly replaced/updated by new search results
//         // Also keep non-staged cards if their card_unique_id is not present in the new search
//         const nonStagedKeepers = currentResults.filter(card => 
//           !card.isStaged && !newCardUniqueIds.has(card.card_unique_id)
//         );
        
//         const nextBulkResults = [...existingStagedCards, ...nonStagedKeepers];
        
//         newCardInstances.forEach(newCard => {
//             // Check if we have an existing *non-staged* card with the same card_unique_id
//             const existingNonStagedCardIndex = nextBulkResults.findIndex(
//                 card => !card.isStaged && card.card_unique_id === newCard.card_unique_id
//             );

//             if (existingNonStagedCardIndex !== -1) {
//                 // If a non-staged card with the same unique ID exists, update its quantity and printing
//                 nextBulkResults[existingNonStagedCardIndex] = {
//                     ...nextBulkResults[existingNonStagedCardIndex],
//                     quantity: nextBulkResults[existingNonStagedCardIndex].quantity + newCard.quantity,
//                     selectedPrinting: newCard.selectedPrinting,
//                     allPrintings: newCard.allPrintings,
//                 };
//                 updatedCount++;
//             } else {
//                 // Otherwise, add it as a new distinct card
//                 nextBulkResults.push(newCard);
//                 addedCount++;
//             }
//         });
        
//         // Sort the results: staged cards first, then non-staged, by display name
//         return nextBulkResults.sort((a, b) => {
//             if (a.isStaged && !b.isStaged) return -1;
//             if (!a.isStaged && b.isStaged) return 1;
//             return (a.selectedPrinting?.display_name || '').localeCompare(b.selectedPrinting?.display_name || '');
//         });
//       });

//       setBulkInput(""); // Clear input for the next search
//       toast({ title: "Search Complete", description: `${addedCount} new card(s) added, ${updatedCount} existing card(s) updated.` });

//     } catch (err) {
//       const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
//       setError(errorMessage);
//       toast({ title: "Search Error", description: errorMessage, variant: "destructive" });
//     } finally {
//       setLoading(false);
//     }
//   };

//   const handleCreateBinder = async (name: string, slug: string, visibility: any) => {
//     if (!user) { toast({ title: "Login Required", variant: "destructive" }); return; }
//     try {
//       const response = await fetch(`/api/users/${user.id}/binders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, slug, visibility }) });
//       const data = await response.json();
//       if (!response.ok) throw new Error(data.error || "Failed to create binder");
//       const newBinder = data.binder;
//       setBinders(current => [...current, newBinder]);
//       setSelectedBinderSlug(newBinder.slug);
//       toast({ title: "Binder Created!", description: `"${name}" has been added.` });
//     } catch (err) {
//       const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
//       toast({ title: "Creation Error", description: errorMessage, variant: "destructive" });
//     }
//   };
  
//   const handleAddToBinder = async () => {
//   const stagedCards = bulkResults.filter(c => c.isStaged);
//   if (stagedCards.length === 0 || !selectedBinderSlug) {
//     toast({ title: "No Staged Cards", description: "Stage cards using the button on the card tiles first.", variant: "destructive"});
//     return;
//   }
  
//   setIsImporting(true);
//   try {
//     const selectedBinder = binders.find(b => b.slug === selectedBinderSlug);
//     if (!selectedBinder) {
//       throw new Error("Selected binder not found");
//     }

//     const printingsPayload = stagedCards.map(instance => ({ 
//       printingId: instance.selectedPrinting.printing_id, 
//       quantity: instance.quantity, 
//       forTrade: instance.forTrade,
//       condition: 'NM', // Default condition
//       notes: '' // Default notes
//     }));

//     const response = await fetch(`/api/binders/${selectedBinder._id}/cards`, { 
//       method: 'POST', 
//       headers: { 'Content-Type': 'application/json' }, 
//       body: JSON.stringify({ printings: printingsPayload }) 
//     });

//     const data = await response.json();
//     if (!response.ok || !data.success) throw new Error(data.error || "Failed to add cards.");
    
//     toast({ 
//       title: "Import Successful!", 
//       description: `${data.summary.added} cards added, ${data.summary.updated} updated, ${data.summary.failed} failed.` 
//     });
    
//     setBulkResults(current => current.filter(c => !c.isStaged)); // Remove staged cards from the list
//   } catch (err) {
//     const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
//     toast({ title: "Import Error", description: errorMessage, variant: "destructive" });
//   } finally { 
//     setIsImporting(false); 
//   }
// };

//   const handleAddToWants = async () => {
//     const stagedCards = bulkResults.filter(c => c.isStaged);
//     if (stagedCards.length === 0) {
//       toast({ title: "No Staged Cards", description: "Stage cards using the button on the card tiles first.", variant: "destructive"});
//       return;
//     }
//     setIsImporting(true);
//     try {
//       const printingsPayload = stagedCards.map(instance => ({ printingId: instance.selectedPrinting.printing_id, quantity: instance.quantity, priority: 'medium' }));
//       const response = await fetch('/api/wants/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ printings: printingsPayload }) });
//       const data = await response.json();
//       if (!response.ok || !data.success) throw new Error(data.error || "Failed to add to wants list.");
//       toast({ title: "Wants List Updated!" });
//       setBulkResults(current => current.filter(c => !c.isStaged)); // Remove staged cards from the list
//     } catch (err) {
//       const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
//       toast({ title: "Wants List Error", description: errorMessage, variant: "destructive" });
//     } finally { setIsImporting(false); }
//   };

//   const toggleStagedStatus = (instanceId: string) => {
//     setBulkResults(current => current.map(card => 
//       card.instanceId === instanceId ? { ...card, isStaged: !card.isStaged } : card
//     ));
//   };
  
//   const clearStaged = () => {
//     setBulkResults(current => current.map(card => ({ ...card, isStaged: false })));
//     toast({ title: "Import List Cleared" });
//   };
  
//   const updateCardQuantity = (instanceId: string, newQuantity: number) => { setBulkResults(current => current.map(card => card.instanceId === instanceId ? { ...card, quantity: Math.max(1, newQuantity) } : card)); };
//   const toggleForTrade = (instanceId: string) => { setBulkResults(current => current.map(card => card.instanceId === instanceId ? { ...card, forTrade: !card.forTrade } : card)); };
//   const removeCard = (instanceId: string) => { setBulkResults(current => current.filter(card => card.instanceId !== instanceId)); toast({ title: "Card Removed" }); };
  
//   const duplicateCard = (instanceId: string): any | null => { 
//     let newInstance: any|null=null; 
//     setBulkResults(current => {
//       const cardToDuplicate = current.find(c => c.instanceId === instanceId);
//       if (!cardToDuplicate) return current;
      
//       newInstance = {
//         ...cardToDuplicate,
//         instanceId: `${cardToDuplicate.card_unique_id}-${Date.now()}-${Math.random()}`, // Ensure new unique instanceId
//         quantity: 1, // Start duplicate with quantity 1
//         isStaged: false, // Duplicates should not be staged by default
//       };
      
//       const insertIndex = current.findIndex(c => c.instanceId === instanceId);
//       const newResults = [...current];
//       // Insert the new instance right after the original
//       newResults.splice(insertIndex + 1, 0, newInstance);
//       return newResults;
//     }); 
//     toast({title:"Card Duplicated",description:"Select a different printing for the new copy if needed."}); 
//     return newInstance; 
//   };

//   const updateCardPrinting = (instanceId: string, newPrinting: any) => { 
//     setBulkResults(current => current.map(card => {
//       if (card.instanceId === instanceId) {
//         return { ...card, selectedPrinting: newPrinting };
//       }
//       return card;
//     })); 
//     toast({title:"Printing Updated",description:`Switched to ${getSetName(newPrinting.set||newPrinting.set_id)}.`}); 
//   };

//   return {
//     state: {
//       bulkInput, bulkResults, loading, error, isImporting,
//       binders,
//       selectedBinderSlug,
//     },
//     handlers: {
//       setBulkInput, handleBulkSearch, updateCardPrinting,
//       updateCardQuantity, toggleForTrade, removeCard, duplicateCard,
//       handleAddToBinder, handleAddToWants,
//       setSelectedBinderSlug,
//       handleCreateBinder,
//       toggleStagedStatus, 
//       clearStaged,      
//     }
//   };
// }
