/**
 * /search with no exact card: shorthand, part of a name, or plain English (via
 * Volzar) → a page of card results plus the /opt link. Discord wants an answer in 3 s and the model can take
 * longer, so the command defers and edits the reply. Paging is stateless: the
 * buttons read the search back from the message's own /opt link.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const afterTasks: Array<() => Promise<void>> = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => { afterTasks.push(task); },
}));
vi.mock('@/lib/services', () => ({ userService: { findByDiscordId: vi.fn() } }));
vi.mock('@/lib/ai/translate-question', () => ({ translateQuestion: vi.fn() }));
vi.mock('@/lib/search/cached-search', () => ({ runCachedSearch: vi.fn() }));

import { searchFallback, handleSearchPage } from './searchFallback.js';
import { FABBAZAAR_GUILD_ID } from '@/lib/discord/links';
import { userService } from '@/lib/services';
import { translateQuestion } from '@/lib/ai/translate-question';
import { runCachedSearch } from '@/lib/search/cached-search';

const mockUser = vi.mocked(userService.findByDiscordId);
const mockTranslate = vi.mocked(translateQuestion);
const mockSearch = vi.mocked(runCachedSearch);
const mockFetch = vi.fn();

const card = (n: number, over = {}) => ({
  printing_id: `print-${n}`, name: `Card ${n}`, pitch: 3, tcg_low: 1.5, tcg_market: 9, ...over,
});
/** The "part of a name" step searches on the name alone. */
const isNameOnly = (f: any) => Boolean(f.name) && !f.types && !f.classes;
let namesMatch = false;
const found = (total: number, printings = Array.from({ length: Math.min(10, total) }, (_, i) => card(i))) =>
  mockSearch.mockImplementation(async (filters: any) => ({
    success: true, cached: false, stored: false, cacheKey: 'k',
    data: isNameOnly(filters) && !namesMatch ? { printings: [], total: 0 } : { printings, total },
  }) as any);

const command = { application_id: 'app-1', token: 'tok-1', member: { user: { id: 'discord-1' } } };
/** Run the command and return what the reply was edited to. */
async function run(text: string, where: { guild_id?: string } = {}) {
  const first = await (await searchFallback({ ...command, ...where }, text)).json();
  for (const task of afterTasks) await task();
  const [url, init] = mockFetch.mock.calls.at(-1) ?? [];
  return { first, url, init, data: init && JSON.parse(init.body) };
}
const buttons = (data: any) => data.components.flatMap((r: any) => r.components);
const link = (data: any) => buttons(data).find((b: any) => b.style === 5)?.url;

beforeEach(() => {
  vi.clearAllMocks();
  afterTasks.length = 0;
  namesMatch = false;
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://fabbazaar.app');
  vi.stubGlobal('fetch', mockFetch);
  mockFetch.mockResolvedValue({ ok: true });
  mockUser.mockResolvedValue({ success: true, data: { _id: 'user-1' } } as any);
  mockTranslate.mockResolvedValue({
    success: true, filters: {}, state: { selectedType: 'instant', selectedSlots: ['aura'], query: 'hero:zyggy' },
  } as any);
  found(26);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('/search fallback', () => {
  it('defers privately, then edits the original reply', async () => {
    const { first, url, init } = await run('instant auras zyggy can play');
    expect(first).toEqual({ type: 5, data: { flags: 64 } });
    expect(url).toBe('https://discord.com/api/v10/webhooks/app-1/tok-1/messages/@original');
    expect(init.method).toBe('PATCH');
  });

  it('lists 10 cards with pitch, link and TCG Low, and links to the same search on /opt', async () => {
    const { data } = await run('instant auras zyggy can play');
    expect(mockTranslate).toHaveBeenCalledWith('user-1', 'instant auras zyggy can play');
    expect(mockSearch.mock.lastCall![0]).toMatchObject({ types: ['instant'], subtypes: ['aura'] });
    expect(mockSearch.mock.lastCall![1]).toMatchObject({ page: 1, limit: 10, groupByCard: true });
    expect(data.content).toContain('instant auras zyggy can play');
    expect(data.content).toContain('26 cards');
    expect(data.content).toContain('🟦 [Card 0](https://fabbazaar.app/printing/print-0) — $1.50');
    expect(link(data)).toBe('https://fabbazaar.app/opt?q=hero%3Azyggy&type=instant&slots=aura');
  });

  it('runs shorthand directly: no AI call and no linked account needed', async () => {
    const { data } = await run('t:aura c:ninja');
    expect(mockTranslate).not.toHaveBeenCalled();
    expect(mockUser).not.toHaveBeenCalled();
    expect(mockSearch.mock.calls[0][0]).toMatchObject({ types: ['aura'], classes: ['ninja'] });
    expect(link(data)).toContain('/opt?q=t%3Aaura');
  });

  it('lists cards with the text in their name before spending a Volzar message', async () => {
    namesMatch = true;
    const { data } = await run('bellow');
    expect(mockTranslate).not.toHaveBeenCalled();
    expect(mockUser).not.toHaveBeenCalled();
    expect(data.content).toContain('26 cards');
    expect(link(data)).toBe('https://fabbazaar.app/opt?q=bellow');
  });

  it('asks an unlinked user to link their account for plain English', async () => {
    mockUser.mockResolvedValue({ success: true, data: null } as any);
    const { first } = await run('cards that stop life gain', { guild_id: FABBAZAAR_GUILD_ID });
    expect(first.data.content).toMatch(/link your discord/i);
    expect(first.data.flags).toBe(64); // their account status is nobody else's business
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockTranslate).not.toHaveBeenCalled();
  });

  it('passes on the reason when Volzar refuses (daily limit)', async () => {
    mockTranslate.mockResolvedValue({ success: false, status: 429, error: 'Daily Volzar limit reached' } as any);
    const { data } = await run('cards that stop life gain');
    expect(data.content).toContain('Daily Volzar limit reached');
  });

  it('says so instead of listing everything when no filter came back', async () => {
    mockTranslate.mockResolvedValue({ success: true, filters: {}, state: {} } as any);
    const { data } = await run('hello there');
    expect(data.content).toMatch(/rephras/i);
  });

  it('still gives the link when nothing matches', async () => {
    found(0);
    const { data } = await run('t:aura c:ninja');
    expect(data.content).toMatch(/no cards/i);
    expect(link(data)).toContain('/opt?');
  });

  it('always finishes the reply, even when the search throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockSearch.mockRejectedValue(new Error('db down'));
    const { data } = await run('t:aura c:ninja');
    expect(data.content).toMatch(/went wrong/i);
    expect(data.content).not.toContain('db down');
  });

  it('never pings anyone and stays under the 2000-character limit', async () => {
    found(500, Array.from({ length: 10 }, (_, i) => card(i, { name: 'N'.repeat(120), printing_id: 'p'.repeat(21) })));
    const { data } = await run(`t:aura ${'@everyone '.repeat(28)}`);
    expect(data.allowed_mentions).toEqual({ parse: [] });
    expect(data.content.length).toBeLessThanOrEqual(2000);
  });
});

describe('who sees the answer', () => {
  const home = { guild_id: FABBAZAAR_GUILD_ID };
  const visibility = async (text: string, where: { guild_id?: string }) => (await run(text, where)).first.data.flags;

  it('an AI answer is public in the FaB Bazaar server', async () => {
    expect(await visibility('instant auras zyggy can play', home)).toBe(0);
  });

  it('an AI answer stays private in other servers and in DMs', async () => {
    expect(await visibility('instant auras zyggy can play', { guild_id: '999' })).toBe(64);
    expect(await visibility('instant auras zyggy can play', {})).toBe(64);
  });

  it('answers that needed no AI stay private, even there', async () => {
    expect(await visibility('t:aura c:ninja', home)).toBe(64);
    namesMatch = true;
    expect(await visibility('bellow', home)).toBe(64);
  });

  it('answers privately when the lookup before "thinking…" fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockSearch.mockRejectedValue(new Error('db down'));
    const { first } = await run('instant auras zyggy can play', home);
    expect(first.data.flags).toBe(64);
    expect(first.data.content).toMatch(/went wrong/i);
  });

  it.each([[4, 4], [68, 68]])('a page turn keeps the message as it was (flags %i)', async (flags, expected) => {
    const { data } = await run('t:aura c:ninja');
    const res = await (await handleSearchPage('search_page:1', { message: { ...data, flags } })).json();
    expect(res.data.flags).toBe(expected);
  });
});

describe('/search fallback paging', () => {
  it('reads the search back from the message link and keeps the question', async () => {
    const { data } = await run('instant auras zyggy can play');
    const next = buttons(data).find((b: any) => b.label === 'Next');
    expect(next.custom_id).toBe('search_page:1');
    expect(buttons(data).find((b: any) => b.label === 'Previous').disabled).toBe(true);

    mockSearch.mockClear();
    const res = await (await handleSearchPage(next.custom_id, { message: data })).json();
    expect(res.type).toBe(7);
    expect(mockSearch.mock.calls[0][0]).toMatchObject({ types: ['instant'], subtypes: ['aura'] });
    expect(mockSearch.mock.calls[0][1]).toMatchObject({ page: 2, limit: 10 });
    expect(res.data.content).toContain('instant auras zyggy can play');
    expect(link(res.data)).toBe(link(data));
    expect(buttons(res.data).some((b: any) => b.label === '2/3')).toBe(true);
  });

  it('a failed page turn is private and never shows the database error', async () => {
    const { data } = await run('t:aura c:ninja');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockSearch.mockResolvedValue({ success: false, error: 'Failed query: select secret' });
    const res = await (await handleSearchPage('search_page:1', { message: data })).json();
    expect(res.data.flags).toBe(64);
    expect(res.data.content).toMatch(/went wrong/i);
    expect(res.data.content).not.toContain('select');
  });

  it('shows no paging buttons for a single page', async () => {
    found(4);
    const { data } = await run('t:aura c:ninja');
    expect(buttons(data).map((b: any) => b.style)).toEqual([5]);
  });
});
