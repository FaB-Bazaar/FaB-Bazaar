// app/api/mcp/tool/tierLists.ts — tier lists for MCP:
//   list_tier_lists, save_tier_list (create or change), delete_tier_list.
// A tier list is the user's own named ranking of heroes; the My Results page
// sets their record against it. The usual way in is a picture of someone's
// list, read by the assistant. Thin proxies over /api/tier-lists.
import { mcpFetch, getMcpApiBaseUrl } from '@/lib/mcp-fetch';
import { describeHero } from '@/lib/results/hero-display';
import { TIER_COLORS, TIER_LIST_FORMATS } from '@/lib/tier-lists/tier-list';

const SITE_URL = 'https://fabbazaar.app';

interface StoredTierList {
  id: string;
  name: string;
  format: string;
  tiers: Array<{ label: string; color: string; heroes: string[] }>;
}

function authHeaders(token: string): Record<string, string> {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

function present(list: StoredTierList) {
  return {
    id: list.id,
    name: list.name,
    format: list.format,
    url: `${SITE_URL}/results?list=${encodeURIComponent(list.id)}`,
    tiers: list.tiers.map((tier) => ({
      label: tier.label,
      color: tier.color,
      heroes: tier.heroes.map((id) => ({ id, name: describeHero(id).name })),
    })),
  };
}

function describeList(list: ReturnType<typeof present>): string {
  const rows = list.tiers.map(
    (tier) => `• ${tier.label} (${tier.heroes.length}): ${tier.heroes.map((h) => h.name).join('; ') || 'no heroes'}`,
  );
  return `${list.name} [${list.format}] — ${list.url}\n${rows.join('\n')}`;
}

const NO_TOKEN = { success: false as const, error: 'Authentication required: no bearer token found.' };
const unexpected = (error: unknown) => ({ success: false as const, error: error instanceof Error ? error.message : 'Unexpected error' });

export const listTierListsTool = {
  name: 'list_tier_lists',
  description: `🏆 LIST TIER LISTS: the user's saved hero tier lists

  A tier list is the user's own named ranking of heroes (e.g. "Road to Nationals 2027 A"): ordered tiers,
  top first, each with a label and heroes. Their My Results page shows their win rate against every hero
  of a list, tier by tier. Private to the user.

  Returns each list's id, name, format, tiers (label, colour, heroes by id and name) and its address.

  📋 **CALL FORMAT:** {}

  💡 Change one with save_tier_list (pass its id); remove one with delete_tier_list.`,

  parameters: { type: 'object', properties: {}, required: [] },

  async handler(_params: any, authenticatedUser?: any, token?: string) {
    try {
      const tokenToUse = authenticatedUser?.mcpToken || token;
      if (!tokenToUse) return NO_TOKEN;

      const response = await mcpFetch(`${getMcpApiBaseUrl()}/api/tier-lists`, { method: 'GET', headers: authHeaders(tokenToUse) });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success || !Array.isArray(json.data?.lists)) {
        return { success: false, error: json?.error || `Could not load your tier lists (HTTP ${response.status}).` };
      }
      const lists = (json.data.lists as StoredTierList[]).map(present);
      return {
        success: true,
        message: lists.length > 0
          ? `🏆 Your tier lists (${lists.length}):\n\n${lists.map(describeList).join('\n\n')}`
          : 'You have no tier lists yet. Make one with save_tier_list.',
        data: { lists },
      };
    } catch (error) {
      return unexpected(error);
    }
  },
};

export const saveTierListTool = {
  name: 'save_tier_list',
  description: `🏆 SAVE A TIER LIST: create a hero tier list, or change one the user already has

  Use when the user shares a tier list (usually a PICTURE of someone's list) and wants it on FaB Bazaar,
  or wants to rename / re-order / fix one. Their My Results page then compares their own results with it.

  • No id → a NEW list (name required). With id (from list_tier_lists) → that list is changed: pass only
    what changes. "tiers" always REPLACES every tier, so send the whole list of tiers, not one row.
  • tiers: top tier first. Each: label (the text on the row, as written), optional color, and heroes in the
    order shown, left to right.
  • heroes: write the FULL hero card name when you can ("Arakni, Marionette", "Bravo, Star of the Show",
    "Dash I/O"), or a hero id from an earlier result. A bare first name is fine when only one hero has it
    ("Kano", "Maxx"). format "cc" uses adult heroes; blitz / silver_age / commoner use young heroes.
  • Nothing is guessed: if any hero cannot be placed, NOTHING is saved and the error names each one, with
    the heroes it could be. Fix those and call again.

  📷 Reading a picture: go row by row. Hero portraits are small and many look alike. If you are not sure
  who a portrait is, ASK the user before saving; do not pick a likely hero. After saving, show the user
  the tiers you saved so they can spot a misread, and give them the link.

  📋 **CALL FORMAT:**
  { "name": "Road to Nationals 2027 A", "format": "cc", "tiers": [
      { "label": "Going To Win A Lot", "color": "red", "heroes": ["Gravy Bones", "Aurora", "Viserai"] },
      { "label": "Wins Every Week", "color": "orange", "heroes": ["Ser Boltyn", "Fang"] } ] }
  { "id": "abc123", "name": "Road to Nationals 2027 B" }`,

  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'An existing list to change (from list_tier_lists). Omit to create a new list.' },
      name: { type: 'string', description: 'The list name. Required for a new list.' },
      format: { type: 'string', enum: TIER_LIST_FORMATS, default: 'cc', description: 'The format the list ranks. Decides adult or young hero cards.' },
      tiers: {
        type: 'array',
        description: 'Every tier, top first. Replaces all tiers of an existing list.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'The text on the row' },
            color: { type: 'string', enum: [...TIER_COLORS], description: 'Row colour. Omitted: red, orange, yellow, green, purple… by position.' },
            heroes: { type: 'array', items: { type: 'string' }, description: 'Hero names or ids, in the order shown' },
          },
          required: ['label', 'heroes'],
        },
      },
    },
    required: [],
  },

  async handler(params: any, authenticatedUser?: any, token?: string) {
    try {
      const id = typeof params?.id === 'string' ? params.id.trim() : '';
      const body: Record<string, unknown> = {};
      for (const key of ['name', 'format', 'tiers'] as const) {
        if (params?.[key] !== undefined) body[key] = params[key];
      }
      if (!id && (typeof body.name !== 'string' || !body.name.trim())) {
        return { success: false, error: 'A new tier list needs a name.' };
      }
      if (id && Object.keys(body).length === 0) {
        return { success: false, error: 'Nothing to change: pass name, format and/or tiers.' };
      }

      const tokenToUse = authenticatedUser?.mcpToken || token;
      if (!tokenToUse) return NO_TOKEN;

      const response = await mcpFetch(
        `${getMcpApiBaseUrl()}/api/tier-lists${id ? `/${encodeURIComponent(id)}` : ''}`,
        { method: id ? 'PATCH' : 'POST', headers: authHeaders(tokenToUse), body: JSON.stringify(body) },
      );
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        return {
          success: false,
          error: `${json?.error || `Could not save the tier list (HTTP ${response.status}).`} Nothing was saved.`,
        };
      }

      const list = present(json.data as StoredTierList);
      return {
        success: true,
        message: `✅ ${id ? 'Updated' : 'Saved'} tier list:\n${describeList(list)}\n\n🎯 NEXT: show the user these tiers so they can check each hero, and give them the link.`,
        data: { list },
      };
    } catch (error) {
      return unexpected(error);
    }
  },
};

export const deleteTierListTool = {
  name: 'delete_tier_list',
  description: `🗑️ DELETE A TIER LIST: remove one of the user's tier lists for good

  Only when the user asks to delete a list. Name the list back to them and confirm first; it cannot be undone.

  📋 **CALL FORMAT:** { "id": "abc123" }   (id from list_tier_lists)`,

  parameters: {
    type: 'object',
    properties: { id: { type: 'string', description: 'The list to delete (from list_tier_lists)' } },
    required: ['id'],
  },

  async handler(params: any, authenticatedUser?: any, token?: string) {
    try {
      const id = typeof params?.id === 'string' ? params.id.trim() : '';
      if (!id) return { success: false, error: 'Which list? Pass its id (see list_tier_lists).' };

      const tokenToUse = authenticatedUser?.mcpToken || token;
      if (!tokenToUse) return NO_TOKEN;

      const response = await mcpFetch(`${getMcpApiBaseUrl()}/api/tier-lists/${encodeURIComponent(id)}`, {
        method: 'DELETE', headers: authHeaders(tokenToUse),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        return { success: false, error: json?.error || `Could not delete the tier list (HTTP ${response.status}).` };
      }
      return { success: true, message: '🗑️ Tier list deleted.', data: { id } };
    } catch (error) {
      return unexpected(error);
    }
  },
};
