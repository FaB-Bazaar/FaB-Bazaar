// app/api/mcp/tool/wantsLists.ts — wants LISTS for MCP:
//   list_wants_lists, create_wants_list, and the shared "which list" lookup
//   that add_to_wants / remove_from_wants / get_wants use.
import { mcpFetch, getMcpApiBaseUrl } from '@/lib/mcp-fetch';
import { matchWantsList } from '@/lib/wants/match-list';
import { WANTS_LIST_PRESETS } from '@/lib/wants/list-visibility';
import { wantsListShareHref } from '@/lib/wants/active-list';

const SITE_URL = 'https://fabbazaar.app';

export interface McpWantsList {
  id: string;
  name: string;
  isDefault: boolean;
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

  A user can keep several wants lists (e.g. one per deck, a cube, a private buy list). "Main" is the
  default list: add_to_wants with no list goes there.

  Returns each list's id, name, card counts, visibility (public / unlisted / private) and its address.

  🖥️ Present as a markdown table: Name | Cards | Copies | Visibility | Link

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
        isDefault: l.isDefault,
        cards: l.itemCount ?? 0,
        copies: l.totalQuantity ?? 0,
        visibility: l.visibility?.level ?? 'public',
        url: listUrl(l),
      }));

      const lines = lists.map(
        (l) => `• ${l.name}${l.isDefault ? ' (default)' : ''} — ${l.cards} card${l.cards === 1 ? '' : 's'}, ${l.copies} cop${l.copies === 1 ? 'y' : 'ies'}, ${l.visibility} — ${l.url}`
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

  • private: true → a private buy list: only the owner sees it, and nobody matches against it.
  • private omitted/false → public: visible to others and counted for trade matching.

  📋 **CALL FORMAT:** { "name": "Kano Deck" }   or   { "name": "Buy list", "private": true }`,

  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The list name' },
      private: { type: 'boolean', default: false, description: 'true = a private buy list only the owner can see' },
    },
    required: ['name'],
  },

  async handler(params: any, authenticatedUser?: any, token?: string) {
    try {
      const name = typeof params?.name === 'string' ? params.name.trim() : '';
      if (!name) return { success: false, error: 'A wants list needs a name.' };

      const tokenToUse = authenticatedUser?.mcpToken || token;
      if (!tokenToUse) return { success: false, error: 'Authentication required: no bearer token found.' };

      const body = params?.private === true ? { name, ...WANTS_LIST_PRESETS.privateBuyList } : { name };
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
        visibility: created.visibility?.level ?? 'public',
        url: listUrl(created),
      };
      return {
        success: true,
        message: `✅ Created the ${list.visibility} wants list "${list.name}" — ${list.url}`,
        data: { list },
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unexpected error' };
    }
  },
};
