// app/api/mcp/tool/updateWants.ts - MCP tool for updating wants list
import { mcpFetch, getMcpApiBaseUrl } from '@/lib/mcp-fetch';
import { resolveWantsListParam, WANTS_LIST_PARAMS } from './wantsLists';
import { defaultPercentOffer, normalizeOffer, type WantOffer } from '@/lib/wants/offer-price';

const PRICE_PARAMS = {
  price: { type: 'number', description: 'Buy lists only: a fixed price in dollars the user will pay.' },
  percentOfTcgLow: {
    type: 'number',
    description: 'Buy lists only: the price as a percent of TCG Low (e.g. 85). Follows the market.',
  },
} as const;

/** The offer named by `price` / `percentOfTcgLow`; undefined when neither is given. */
function readOffer(source: any): { ok: true; offer?: WantOffer } | { ok: false; error: string } {
  const hasPrice = source?.price !== undefined && source?.price !== null;
  const hasPercent = source?.percentOfTcgLow !== undefined && source?.percentOfTcgLow !== null;
  if (!hasPrice && !hasPercent) return { ok: true };
  if (hasPrice && hasPercent) return { ok: false, error: 'Give either price or percentOfTcgLow, not both.' };
  const parsed = normalizeOffer(hasPrice ? { mode: 'fixed', value: source.price } : { mode: 'percent', value: source.percentOfTcgLow });
  if (!parsed.ok) return parsed;
  return { ok: true, offer: parsed.offer ?? undefined };
}

const offerText = (offer: WantOffer) => (offer.mode === 'fixed' ? `$${offer.value.toFixed(2)}` : `${offer.value}% of TCG Low`);

export const updateWantsTool = {
    name: 'add_to_wants',
    description: `📝 WANTS LIST MANAGEMENT TOOL (Works independently)
  
  Update your wants list with selected printings, quantities, and priorities using secure API endpoint.
  
  🔥 FEATURES:
  • Batch printing mode (add multiple cards at once)
  • Priority settings (high, medium, low) with medium as default  
  • Quantity support for playsets
  • Notes support for additional context
  • Two-step preview/confirm process
  
  💡 Note: This tool works independently but gets MUCH better results when you use the resource-dependent search tools to find cards first.
  
  📝 OPERATION MODE:
  
  🎯 **Batch Printing Mode**:
     Add multiple printings in one operation
     - Use: printings parameter  
     - Format: [{ printingId, quantity?, priority?, notes? }]
     - Default priority: "medium" if not specified
     - Default quantity: 1 if not specified
  
  🔄 **Two-Step Process:**
     1. mode: "preview" - Show what will be added
     2. mode: "confirm" - Actually execute the operation
  
  📚 Workflow: search_printings → pick printing_id(s) → add_to_wants.

  ⚠️ printingId is the 21-char nanoid from search_printings (e.g. "GnC8TwPjbFPDNrhDHFwQb"),
     NOT the collector number (EVR014) or card name.

  📋 **CALL FORMAT:**
  {
    "mode": "confirm",
    "printings": [
      { "printingId": "GnC8TwPjbFPDNrhDHFwQb", "quantity": 1, "priority": "high" },
      { "printingId": "cLHGKMCjPb89zwNPmMFBp", "quantity": 1, "priority": "medium", "notes": "For CnC deck" }
    ]
  }

  Use mode "preview" first to see what will be added, then "confirm" to execute.

  🗂️ **Several wants lists?** Pass listName (or listId) to add to a specific list — see list_wants_lists.
     Without it, cards go to the user's default "Main" list.
     { "mode": "confirm", "listName": "Kano Deck", "printings": [ … ] }

  💵 **Buy lists** (kind "buylist" in list_wants_lists): each card carries the price the user will pay.
     - Nothing given → new cards are priced at 85% of TCG Low (a card already on the list keeps its price).
     - percentOfTcgLow or price → that price instead, for the whole call or on one printing
       (a printing's own value wins). Never both on the same card.
     - Not allowed on a wants list.
     { "mode": "confirm", "listName": "Buying", "percentOfTcgLow": 80,
       "printings": [ { "printingId": "…" }, { "printingId": "…", "price": 12.5 } ] }`,
    
    parameters: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['preview', 'confirm'],
          default: 'preview',
          description: 'preview: Show what will be added, confirm: Actually add to wants list'
        },
        
        // Batch printing mode (primary mode)
        printings: {
          type: 'array',
          description: 'Batch printing mode - add multiple printings at once',
          items: {
            type: 'object',
            properties: {
              printingId: {
                type: 'string',
                description: 'The printing ID to add to wants list'
              },
              quantity: {
                type: 'number',
                default: 1,
                description: 'Quantity wanted (default: 1)'
              },
              priority: {
                type: 'string',
                enum: ['high', 'medium', 'low'],
                default: 'medium',
                description: 'Priority level (default: medium)'
              },
              notes: {
                type: 'string',
                default: '',
                description: 'Additional notes about why you want this card'
              },
              ...PRICE_PARAMS,
            },
            required: ['printingId']
          }
        },

        ...WANTS_LIST_PARAMS,
        ...PRICE_PARAMS,
      },
      required: ['printings']
    },
  
    async handler(params: any, authenticatedUser?: any, mcpToken?: string) {
      // Use the MCP-specific API base URL helper
      const API_BASE_URL = getMcpApiBaseUrl();
      const endpoint = `${API_BASE_URL}/api/wants/add`;
      
      try {
        const {
          mode = 'preview',
          printings
        } = params;

        // Validate input
        if (!printings || !Array.isArray(printings) || printings.length === 0) {
          return {
            success: false,
            error: 'Must provide printings array with at least one item'
          };
        }

        // Validate each printing
        for (const printing of printings) {
          if (!printing.printingId) {
            return {
              success: false,
              error: 'Each printing must have a printingId'
            };
          }
        }

        const tokenToUse = authenticatedUser?.mcpToken || mcpToken;

        if (!tokenToUse) {
          return {
            success: false,
            error: 'Authentication required: no bearer token found.'
          };
        }

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${tokenToUse}`
        };

        const urlWithParams = endpoint;

        // Which list (only looked up when the call names one)
        const listChoice = await resolveWantsListParam(params, tokenToUse);
        if (!listChoice.ok) {
          return { success: false, error: listChoice.error };
        }
        const targetList = listChoice.list;
        const isBuyList = targetList?.kind === 'buylist';
        const destination = targetList ? `the "${targetList.name}" ${isBuyList ? 'buy list' : 'wants list'}` : 'wants list';

        // Prices (buy lists only): the call's, each printing's own, else 85% of TCG Low for new cards
        const callOffer = readOffer(params);
        if (!callOffer.ok) return { success: false, error: callOffer.error };
        const itemOffers: Array<WantOffer | undefined> = [];
        for (const p of printings) {
          const own = readOffer(p);
          if (!own.ok) return { success: false, error: `${p.printingId}: ${own.error}` };
          itemOffers.push(own.offer);
        }
        if (!isBuyList && (callOffer.offer || itemOffers.some(Boolean))) {
          return {
            success: false,
            error: 'A price can only be set on a buy list. Name a buy list with listName / listId (see list_wants_lists), or create one with create_wants_list kind "buylist".',
          };
        }
        const defaultOffer = isBuyList && !callOffer.offer ? defaultPercentOffer() : undefined;
        const payingOf = (i: number) => {
          const offer = itemOffers[i] ?? callOffer.offer ?? defaultOffer;
          return offer ? { paying: offerText(offer) } : {};
        };
        
        // Calculate summary info
        const totalCards = printings.reduce((sum, p) => sum + (p.quantity || 1), 0);
        const priorityCounts = printings.reduce((counts: any, p) => {
          const priority = p.priority || 'medium';
          counts[priority] = (counts[priority] || 0) + 1;
          return counts;
        }, {});
        
        const previewMessage = `Adding ${printings.length} printings (${totalCards} total cards) to ${destination}`;
        const priorityBreakdown = Object.entries(priorityCounts)
          .map(([priority, count]) => `${count} ${priority}`)
          .join(', ');
        
        // Preview mode - don't make the API call
        if (mode === 'preview') {
          return {
            success: true,
            mode: 'preview',
            operation: 'batch_wants',
            message: `Preview: ${previewMessage}`,
            printings: printings.map((p, i) => ({
              printingId: p.printingId,
              quantity: p.quantity || 1,
              priority: p.priority || 'medium',
              notes: p.notes || '',
              ...payingOf(i),
            })),
            summary: {
              total_printings: printings.length,
              total_cards: totalCards,
              priority_breakdown: priorityBreakdown
            },
            next_step: "Call again with mode='confirm' to execute"
          };
        }
        
        // Confirm mode - make the actual API call
        console.log(`[UpdateWants] Making API call to add cards to wants list`);
        console.log(`[UpdateWants] Full URL: ${urlWithParams}`);
        
        // Prepare request body (using the batch format from your wants API)
        const requestBody = {
          printings: printings.map((p, i) => ({
            printingId: p.printingId,
            quantity: p.quantity || 1,
            priority: p.priority || 'medium',
            notes: p.notes || '',
            ...(itemOffers[i] ? { offer: itemOffers[i] } : {}),
          })),
          ...(targetList ? { wantsListId: targetList.id } : {}),
          ...(callOffer.offer ? { offer: callOffer.offer } : {}),
          // the default never replaces the price of a card already on the list
          ...(defaultOffer ? { offerIfNew: defaultOffer } : {}),
        };
        
        console.log(`[UpdateWants] Request body:`, JSON.stringify(requestBody, null, 2));
        
        const response = await mcpFetch(urlWithParams, {
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody),
        });
        
        if (!response.ok) {
          const errorText = await response.text();
          console.error(`[UpdateWants] HTTP ${response.status}:`, errorText);
          
          return {
            success: false,
            error: `HTTP ${response.status}: ${errorText}`,
            status: response.status,
            debug: {
              url: urlWithParams,
              headers: Object.keys(headers),
              authenticatedUser: authenticatedUser ? `${authenticatedUser.username} (${authenticatedUser.email})` : 'None',
              tokenProvided: !!tokenToUse
            }
          };
        }
        
        const result = await response.json();
        console.log('[UpdateWants] API Response:', result);
        
        if (!result.success) {
          return {
            success: false,
            error: result.error || 'API returned success: false',
            details: result
          };
        }
        
        // Success! Format the response
        const baseResponse = {
          success: true,
          mode: 'confirm',
          operation: 'batch_wants',
          authMethod: result.authMethod,
          authenticatedUser: result.authenticatedUser
        };
        
        // Add operation-specific details
        if (result.summary) {
          // Batch operation response
          return {
            ...baseResponse,
            summary: result.summary,
            message: `✅ ${targetList ? `"${targetList.name}": ` : ''}Successfully processed ${result.summary.total} cards: ${result.summary.added} added, ${result.summary.updated} updated via ${result.authMethod} authentication`,
            details: result.results,
            priority_breakdown: priorityBreakdown
          };
        } else {
          // Fallback for single operation response
          return {
            ...baseResponse,
            message: `✅ Successfully added cards to ${destination} via ${result.authMethod} authentication`
          };
        }
        
      } catch (error) {
        console.error('[UpdateWants] Fetch error:', error);
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Network or parsing error',
          type: 'fetch_error'
        };
      }
    }
  };
  
  export default updateWantsTool;