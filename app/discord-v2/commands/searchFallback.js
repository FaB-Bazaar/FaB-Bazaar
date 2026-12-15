// app/discord-v2/commands/searchFallback.js
// /search when no card has exactly that name. Cheapest reading first:
//   1. shorthand ("t:aura c:ninja")
//   2. part of a card name ("bellow")
//   3. plain English, through Volzar like the /opt Volzar scope
// → a page of card results plus the /opt link.
//
// Discord wants an answer within 3 s and the model can take longer, so the
// reply is deferred and edited afterwards. Paging stores nothing: the
// buttons read the search back from the /opt link in their own message (the
// search itself doesn't fit in a 100-character custom_id).
import { NextResponse, after } from 'next/server';
import { InteractionResponseType } from 'discord-interactions';
import { FABBAZAAR_GUILD_ID } from '@/lib/discord/links';
import { userService } from '@/lib/services';
import { translateQuestion } from '@/lib/ai/translate-question';
import { runCachedSearch } from '@/lib/search/cached-search';
import { SHORTHAND_RE } from '@/lib/search/build-server-filters';
import { optQueryToSearchRequest } from '@/lib/search/opt-search-request';
import { DEFAULT_OPT_STATE, paramsToUiState, uiStateToParams } from '@/lib/search/opt-url-state';
import { optStateToChips } from '@/lib/search/opt-state-describe';
import { createDeferredResponse, createErrorResponse } from '../responses.js';

const PER_PAGE = 10;
const MAX_CONTENT = 2000; // Discord's message cap
const MAX_LINK = 512; // Discord's link-button cap
const PITCH_SQUARES = { 1: '🟥', 2: '🟨', 3: '🟦' };
const NO_PITCH = '▫️';
const LINK_BUTTON = 5;

const FAILED = 'Something went wrong with that search. Please try again.';

const plain = (content) => ({ content, components: [], allowed_mentions: { parse: [] } });

function formatCard(p) {
  const price = p.tcg_low ?? p.tcg_market;
  const url = `${process.env.NEXT_PUBLIC_APP_URL}/printing/${p.printing_id}`;
  return `${PITCH_SQUARES[p.pitch] ?? NO_PITCH} [${p.name.slice(0, 80)}](${url})${price ? ` — $${price.toFixed(2)}` : ''}`;
}

/** One page of results for an /opt query string, as Discord message data. */
async function renderPage(optQuery, questionLine, page) {
  const request = optQueryToSearchRequest(optQuery);
  if (!request) return plain("I couldn't turn that into a search. Try rephrasing it.");

  const result = await runCachedSearch(request.filters, { ...request.options, page: page + 1, limit: PER_PAGE });
  if (!result.success) throw new Error(result.error);
  const { printings, total } = result.data;

  const state = { ...DEFAULT_OPT_STATE, ...paramsToUiState(new URLSearchParams(optQuery)) };
  const filters = [state.query, ...optStateToChips(state).map((c) => c.label)].filter(Boolean).join(' · ').slice(0, 200);
  const count = total === 0 ? 'No cards found' : `${total} card${total === 1 ? '' : 's'}`;

  const lines = [questionLine, `**${count}** · ${filters}`, '', ...printings.map(formatCard)];
  while (lines.join('\n').length > MAX_CONTENT) lines.pop();

  const components = [];
  const pages = Math.ceil(total / PER_PAGE);
  if (pages > 1) {
    components.push({
      type: 1,
      components: [
        { type: 2, style: 2, label: 'Previous', custom_id: `search_page:${page - 1}`, disabled: page <= 0 },
        { type: 2, style: 2, label: `${page + 1}/${pages}`, custom_id: 'search_page_indicator', disabled: true },
        { type: 2, style: 1, label: 'Next', custom_id: `search_page:${page + 1}`, disabled: page + 1 >= pages },
      ],
    });
  }
  components.push({
    type: 1,
    components: [{ type: 2, style: LINK_BUTTON, label: 'Open this search', url: `${process.env.NEXT_PUBLIC_APP_URL}/opt?${optQuery}` }],
  });
  return { content: lines.join('\n'), components, allowed_mentions: { parse: [] } };
}

const toOptQuery = (state) => uiStateToParams({ ...DEFAULT_OPT_STATE, ...state }).toString();

/** Does any card have this text in its name? Same search the /opt name box runs. */
async function isPartOfAName(question) {
  const request = optQueryToSearchRequest(toOptQuery({ query: question }));
  if (!request) return false;
  const result = await runCachedSearch(request.filters, { ...request.options, limit: PER_PAGE });
  return result.success && result.data.total > 0;
}

/** `askAs` = the user whose Volzar message this spends; null = no AI needed. */
async function answer(question, askAs) {
  let state = { query: question };
  if (askAs) {
    const translated = await translateQuestion(askAs, question);
    if (!translated.success) return plain(translated.error);
    state = translated.state;
  }

  const optQuery = toOptQuery(state);
  if (`${process.env.NEXT_PUBLIC_APP_URL}/opt?${optQuery}`.length > MAX_LINK) {
    return plain('That search is too long. Try a shorter one.');
  }
  return renderPage(optQuery, `> ${question}`, 0);
}

export async function searchFallback(body, text) {
  const question = text.replace(/\s+/g, ' ').trim();
  const discordId = body.member?.user?.id || body.user?.id;

  // Decided before deferring: "thinking…" already fixes who sees the answer.
  let askAs = null;
  try {
    // The first two readings need no AI, so they need no account either.
    if (!SHORTHAND_RE.test(question) && !(await isPartOfAName(question))) {
      const user = await userService.findByDiscordId(discordId);
      if (!user.success || !user.data) {
        return createErrorResponse(`No card named "${question}". Check the spelling, or link your Discord account on https://fabbazaar.app to describe the cards you want in plain English.`, true);
      }
      askAs = String(user.data._id);
    }
  } catch (error) {
    console.error('[Discord Search] failed:', error);
    return createErrorResponse(FAILED, true);
  }

  after(async () => {
    let data;
    try {
      data = await answer(question, askAs);
    } catch (error) {
      console.error('[Discord Search] failed:', error);
      data = plain(FAILED);
    }
    try {
      // The interaction token authorises this edit; no bot token involved.
      const res = await fetch(`https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}/messages/@original`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, flags: 4 }), // SUPPRESS_EMBEDS
      });
      if (!res.ok) console.error('[Discord Search] reply edit failed:', res.status, await res.text());
    } catch (error) {
      console.error('[Discord Search] reply edit failed:', error);
    }
  });

  // AI answers are shared with the channel in our own server; the rest are private.
  const isPublic = askAs !== null && body.guild_id === FABBAZAAR_GUILD_ID;
  return createDeferredResponse(!isPublic);
}

/** Previous / Next: `search_page:<page>`. */
export async function handleSearchPage(customId, body) {
  const page = Math.max(0, parseInt(customId.split(':')[1], 10) || 0);
  const link = (body.message?.components ?? []).flatMap((row) => row.components ?? []).find((c) => c.style === LINK_BUTTON)?.url;
  if (!link) return createErrorResponse('This search has expired. Run /search again.', true);

  const flags = 4 | ((body.message.flags ?? 0) & 64); // stays as private or public as it was
  const questionLine = body.message.content.split('\n')[0];
  try {
    const data = await renderPage(new URL(link).search.slice(1), questionLine, page);
    return NextResponse.json({ type: InteractionResponseType.UPDATE_MESSAGE, data: { ...data, flags } });
  } catch (error) {
    // Caught here: the route's own catch posts the raw error publicly.
    console.error('[Discord Search] page failed:', error);
    return createErrorResponse(FAILED, true);
  }
}
