// app/api/mcp/tool/combos/manageCombo.ts
import { mcpFetch, getMcpApiBaseUrl } from '@/lib/mcp-fetch';

const ACTIONS = ['list', 'get', 'create', 'update', 'delete'] as const;
type Action = typeof ACTIONS[number];

type ToolResult = { success: boolean; data?: any; message?: string; error?: string };

const describeCombo = (c: any) =>
  `**${c.title}** (\`${c.id}\`) — ${c.snapshot?.hero?.name ?? '?'} vs ${c.snapshot?.opponent?.name ?? '?'}, turn ${c.snapshot?.turn ?? '?'}`
  + `, ${c.snapshot?.steps?.length ?? 0} steps${c.author ? `, by ${c.author}` : ''}`
  + (c.cards?.length ? `\n   cards: ${c.cards.map((card: any) => `${card.name}${card.isKey ? ' (key)' : ''} \`${card.cardUniqueId}\``).join(', ')}` : '');

export const manageComboTool = {
  name: 'manage_combo',
  description: `🧩 MANAGE COMBOS (superadmin only): the shared combo library at /combos.

A combo is one turn of a recorded game, saved once so articles and card pages can share it. Players add and edit their own on the website; this tool is the admin's way in.

ACTIONS:
  • list   — search the library. Optional: q (title or card name), cardUniqueId, heroId, limit.
  • get    — one combo. Needs comboId.
  • create — save a turn of YOUR OWN game. Needs deckId (the deck's public id, from list_decks), resultId (from list_results), turn (number), title. Optional: description, captions (one per step).
  • update — needs comboId and any of title, description, captions, cards.
             cards REPLACES the whole list the combo is filed under: [{ cardUniqueId, isKey }]. isKey marks the few cards the combo is about.
  • delete — needs comboId. Removes it for everyone; cannot be undone.

cardUniqueId is the 21-char card id from search_printings (not a printing_id).`,

  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ACTIONS], description: 'What to do.' },
      comboId: { type: 'string', description: 'The combo id (get, update, delete).' },
      q: { type: 'string', description: 'list: words in the title or in a card name.' },
      cardUniqueId: { type: 'string', description: 'list: only combos filed under this card.' },
      heroId: { type: 'string', description: 'list: only combos played by this hero (Talishar hero id, e.g. "maxx_the_hype_nitro").' },
      limit: { type: 'number', description: 'list: how many to return (default 24, max 100).' },
      deckId: { type: 'string', description: 'create: public id of your deck (from list_decks).' },
      resultId: { type: 'string', description: 'create: the game (from list_results).' },
      turn: { type: 'number', description: 'create: the turn of that game to save.' },
      title: { type: 'string', description: 'create, update: the combo title.' },
      description: { type: 'string', description: 'create, update: notes on what makes it work.' },
      captions: { type: 'array', items: { type: 'string' }, description: 'create, update: one caption per step, in order.' },
      cards: {
        type: 'array',
        description: 'update: the full list of cards the combo is filed under.',
        items: {
          type: 'object',
          properties: { cardUniqueId: { type: 'string' }, isKey: { type: 'boolean' } },
          required: ['cardUniqueId'],
        },
      },
    },
    required: ['action'],
  },

  async handler(params: any, authenticatedUser?: any, token?: string): Promise<ToolResult> {
    const tokenToUse = authenticatedUser?.mcpToken || token;
    if (!tokenToUse) return { success: false, error: 'Authentication required: no token found.' };

    const action = params?.action as Action;
    if (!ACTIONS.includes(action)) {
      return { success: false, error: `Unknown action. Use one of: ${ACTIONS.join(', ')}.` };
    }

    const base = `${getMcpApiBaseUrl()}/api/combos`;
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenToUse}` };
    const needsCombo = action === 'get' || action === 'update' || action === 'delete';
    if (needsCombo && !params.comboId) {
      return { success: false, error: `${action} needs comboId (find it with action "list").` };
    }
    const comboUrl = `${base}/${encodeURIComponent(params.comboId ?? '')}`;

    let url = base;
    let init: { method: string; headers: Record<string, string>; body?: string } = { method: 'GET', headers };

    if (action === 'list') {
      const query = new URLSearchParams();
      if (params.q) query.set('q', String(params.q));
      if (params.cardUniqueId) query.set('card', String(params.cardUniqueId));
      if (params.heroId) query.set('hero', String(params.heroId));
      if (params.limit) query.set('limit', String(params.limit));
      url = `${base}?${query.toString()}`;
    } else if (action === 'get') {
      url = comboUrl;
    } else if (action === 'create') {
      const missing = ['deckId', 'resultId', 'title'].filter((key) => !params[key]);
      if (typeof params.turn !== 'number') missing.push('turn');
      if (missing.length) return { success: false, error: `create needs: ${missing.join(', ')}.` };
      const body: Record<string, unknown> = {
        deckId: params.deckId, resultId: params.resultId, turn: params.turn, title: params.title,
      };
      if (params.description !== undefined) body.description = params.description;
      if (params.captions !== undefined) body.captions = params.captions;
      init = { method: 'POST', headers, body: JSON.stringify(body) };
    } else if (action === 'update') {
      const body: Record<string, unknown> = {};
      for (const key of ['title', 'description', 'captions', 'cards']) {
        if (params[key] !== undefined) body[key] = params[key];
      }
      if (Object.keys(body).length === 0) {
        return { success: false, error: 'update needs at least one of: title, description, captions, cards.' };
      }
      url = comboUrl;
      init = { method: 'PATCH', headers, body: JSON.stringify(body) };
    } else {
      url = comboUrl;
      init = { method: 'DELETE', headers };
    }

    try {
      const response = await mcpFetch(url, init);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        return { success: false, error: `${result.error || 'Request failed'} (HTTP ${response.status})` };
      }
      if (action === 'list') {
        const items = result.data?.items ?? [];
        const lines = items.map((c: any, i: number) => `${i + 1}. ${describeCombo(c)}`);
        return {
          success: true,
          data: result.data,
          message: items.length ? `🧩 ${result.data.total} combo(s):\n${lines.join('\n')}` : 'No combos match.',
        };
      }
      if (action === 'delete') return { success: true, message: `✅ Deleted combo \`${params.comboId}\`.` };
      const verb = action === 'create' ? 'Saved' : action === 'update' ? 'Updated' : 'Combo';
      return { success: true, data: result.data, message: `✅ ${verb}: ${describeCombo(result.data)}` };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to manage combos.' };
    }
  },
};
