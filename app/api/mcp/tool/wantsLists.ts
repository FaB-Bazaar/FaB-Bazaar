// app/api/mcp/tool/wantsLists.ts — wants LISTS for MCP:
//   list_wants_lists, create_wants_list, and the shared "which list" lookup
//   that add_to_wants / remove_from_wants / get_wants use.
import { mcpFetch, getMcpApiBaseUrl } from '@/lib/mcp-fetch';
import { matchWantsList } from '@/lib/wants/match-list';
import { wantsListShareHref } from '@/lib/wants/active-list';

const SITE_URL = 'https://fabbazaar.app';

export interface McpWantsList {
  id: string;
  name: string;
  isDefault: boolean;
  kind?: string;
  itemCount?: number;
  totalQuantity?: number;
  visibility?: { level?: string };
}

/** Schema for the optional "which list" parameters, shared by the wants tools. */
export const WANTS_LIST_PARAMS = {
  listName: {
    type: 'string',
    description:
      'Optional: the wants list to use, by its exact name (see list_wants_lists). Omit for the default behaviour.',
  },
  listId: {
    type: 'string',
    description: 'Optional: the wants list to use, by id (from list_wants_lists). Wins over listName.',
  },
} as const;

function authHeaders(token: string): Record<string, string> {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function fetchWantsLists(token: string): Promise<{ ok: true; lists: McpWantsList[] } | { ok: false; error: string }> {
  const response = await mcpFetch(`${getMcpApiBaseUrl()}/api/wants/lists`, { method: 'GET', headers: authHeaders(token) });
  if (!response.ok) return { ok: false, error: `Could not load your wants lists (HTTP ${response.status}).` };
  const json = await response.json();
  if (!json?.success || !Array.isArray(json.data)) return { ok: false, error: json?.error || 'Could not load your wants lists.' };
  return { ok: true, lists: json.data };
}

/**
 * The list a tool call named (by listId or listName), or null when it named
 * none — in which case NO lookup is made and the tool behaves as it always did.
 */
export async function resolveWantsListParam(
  params: { listId?: string; listName?: string },
  token: string
): Promise<{ ok: true; list: McpWantsList | null } | { ok: false; error: string }> {
  if (!params?.listId?.trim() && !params?.listName?.trim()) return { ok: true, list: null };
  const loaded = await fetchWantsLists(token);
  if (!loaded.ok) return loaded;
  return matchWantsList(loaded.lists, params);
}

const listUrl = (list: { id: string }) => `${SITE_URL}${wantsListShareHref(list)}`;

export const listWantsListsTool = {
  name: 'list_wants_lists',
  description: `🗂️ LIST WANTS LISTS: the user's named wants lists

  A user can keep several lists (e.g. one per deck, a cube). "Main" is the default list: add_to_wants with
  no list goes there. Each list is one of two KINDS:
   • wants   — cards they are looking to trade for (counted in who-wants and trade matching)
   • buylist — cards they will PAY for; each card can carry an offer (a fixed price or a % of TCG Low).
               Kept out of who-wants and trade matching.

  Returns each list's id, name, kind, card counts, visibility (public / unlisted / private) and its address.

  🖥️ Present as a markdown table: Name | Kind | Cards | Copies | Visibility | Link

  📋 **CALL FORMAT:** {}

  💡 Use the name (or id) with add_to_wants / remove_from_wants / get_wants via listName / listId.`,

  parameters: { type: 'object', properties: {}, required: [] },

  async handler(_params: any, authenticatedUser?: any, token?: string) {
    try {
      const tokenToUse = authenticatedUser?.mcpToken || token;
      if (!tokenToUse) return { success: false, error: 'Authentication required: no bearer token found.' };

      const loaded = await fetchWantsLists(tokenToUse);
      if (!loaded.ok) return { success: false, error: loaded.error };

      const lists = loaded.lists.map((l) => ({
        id: l.id,
        name: l.name,
        kind: l.kind === 'buylist' ? 'buylist' : 'wants',
        isDefault: l.isDefault,
        cards: l.itemCount ?? 0,
        copies: l.totalQuantity ?? 0,
        visibility: l.visibility?.level ?? 'public',
        url: listUrl(l),
      }));

      const lines = lists.map(
        (l) => `• ${l.name}${l.isDefault ? ' (default)' : ''}${l.kind === 'buylist' ? ' [buy list]' : ''} — ${l.cards} card${l.cards === 1 ? '' : 's'}, ${l.copies} cop${l.copies === 1 ? 'y' : 'ies'}, ${l.visibility} — ${l.url}`
      );
      return {
        success: true,
        message: `🗂️ Your wants lists (${lists.length}):\n${lines.join('\n')}`,
        data: { lists },
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unexpected error' };
    }
  },
};

export const createWantsListTool = {
  name: 'create_wants_list',
  description: `➕ CREATE A WANTS LIST: a new named list alongside the user's Main list

  Use when the user wants a separate list (for a deck, a cube, cards to buy…). Then add cards to it with
  add_to_wants and listName.

  • kind: "wants" (default) → cards to trade for; counted in who-wants and trade matching.
  • kind: "buylist" → cards the user will pay for. Public by default, but kept out of who-wants and
    trade matching; each card can carry an offer price.
  • private: true → only the owner can see it (either kind). Omitted → public.

  📋 **CALL FORMAT:** { "name": "Kano Deck" }   or   { "name": "Buying", "kind": "buylist" }`,

  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The list name' },
      kind: { type: 'string', enum: ['wants', 'buylist'], default: 'wants', description: 'wants = to trade for; buylist = will pay for' },
      private: { type: 'boolean', default: false, description: 'true = only the owner can see the list' },
    },
    required: ['name'],
  },

  async handler(params: any, authenticatedUser?: any, token?: string) {
    try {
      const name = typeof params?.name === 'string' ? params.name.trim() : '';
      if (!name) return { success: false, error: 'A wants list needs a name.' };

      const kind = params?.kind;
      if (kind !== undefined && kind !== 'wants' && kind !== 'buylist') {
        return { success: false, error: 'kind must be "wants" or "buylist".' };
      }

      const tokenToUse = authenticatedUser?.mcpToken || token;
      if (!tokenToUse) return { success: false, error: 'Authentication required: no bearer token found.' };

      const body = {
        name,
        ...(kind === 'buylist' ? { kind } : {}),
        ...(params?.private === true ? { visibility: { level: 'private' } } : {}),
      };
      const response = await mcpFetch(`${getMcpApiBaseUrl()}/api/wants/lists`, {
        method: 'POST',
        headers: authHeaders(tokenToUse),
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        return { success: false, error: json?.error || `Could not create the list (HTTP ${response.status}).` };
      }

      const created = json.data;
      const list = {
        id: created.id,
        name: created.name,
        kind: created.kind === 'buylist' ? 'buylist' : 'wants',
        visibility: created.visibility?.level ?? 'public',
        url: listUrl(created),
      };
      return {
        success: true,
        message: `✅ Created the ${list.visibility} ${list.kind === 'buylist' ? 'buy list' : 'wants list'} "${list.name}" — ${list.url}`,
        data: { list },
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unexpected error' };
    }
  },
};
