/**
 * Unit tests for the manage_combo MCP handler (superadmin).
 * A thin wrapper over /api/combos: the API decides who may do what (a token
 * that is not an admin's is refused there), this maps actions to requests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/mcp-fetch', () => ({
  getMcpApiBaseUrl: () => 'http://localhost:3000',
  mcpFetch: vi.fn(),
}))

import { manageComboTool } from './manageCombo'
import { mcpFetch } from '@/lib/mcp-fetch'

const mockFetch = vi.mocked(mcpFetch)
const reply = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) })
const combo = { id: 'c1', title: 'Five swings', author: 'cakes', snapshot: { turn: 8, hero: { name: 'Maxx' }, opponent: { name: 'Arakni' }, steps: [{}, {}] }, cards: [{ cardUniqueId: 'A', name: 'Hit the Gas', isKey: true }] }
const user = { mcpToken: 'tok' }
const lastCall = () => {
  const [url, opts] = mockFetch.mock.calls[mockFetch.mock.calls.length - 1] as [string, any]
  return { url, method: opts?.method ?? 'GET', body: opts?.body ? JSON.parse(opts.body) : undefined, auth: opts?.headers?.Authorization }
}

beforeEach(() => { vi.clearAllMocks() })

describe('manageComboTool', () => {
  it('needs a token', async () => {
    const res = await manageComboTool.handler({ action: 'list' })
    expect(res.success).toBe(false)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('refuses an action it does not know', async () => {
    const res = await manageComboTool.handler({ action: 'explode' }, user, 'tok')
    expect(res.success).toBe(false)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('list: searches the library with the filters given', async () => {
    mockFetch.mockResolvedValue(reply(200, { success: true, data: { items: [combo], total: 1 } }) as any)
    const res = await manageComboTool.handler({ action: 'list', q: 'hit the gas', cardUniqueId: 'A', heroId: 'maxx_the_hype_nitro', limit: 5 }, user, 'tok')
    const call = lastCall()
    expect(call.method).toBe('GET')
    expect(call.url).toContain('/api/combos?')
    expect(call.url).toContain('q=hit+the+gas')
    expect(call.url).toContain('card=A')
    expect(call.url).toContain('hero=maxx_the_hype_nitro')
    expect(call.url).toContain('limit=5')
    expect(res.success).toBe(true)
    expect(res.message).toContain('Five swings')
    expect(res.message).toContain('c1')
  })

  it('get: reads one combo', async () => {
    mockFetch.mockResolvedValue(reply(200, { success: true, data: combo }) as any)
    const res = await manageComboTool.handler({ action: 'get', comboId: 'c1' }, user, 'tok')
    expect(lastCall().url).toMatch(/\/api\/combos\/c1$/)
    expect(res).toMatchObject({ success: true, data: { id: 'c1' } })
  })

  it('create: sends the game turn and text with the caller’s token', async () => {
    mockFetch.mockResolvedValue(reply(201, { success: true, data: combo }) as any)
    const res = await manageComboTool.handler({ action: 'create', deckId: 'deck-pub', resultId: 'game-1', turn: 8, title: 'Five swings', description: 'd', captions: ['a'] }, user, 'tok')
    const call = lastCall()
    expect(call.method).toBe('POST')
    expect(call.url).toMatch(/\/api\/combos$/)
    expect(call.auth).toBe('Bearer tok')
    expect(call.body).toEqual({ deckId: 'deck-pub', resultId: 'game-1', turn: 8, title: 'Five swings', description: 'd', captions: ['a'] })
    expect(res.success).toBe(true)
  })

  it.each([
    [{ action: 'create', resultId: 'g', turn: 1, title: 't' }],
    [{ action: 'create', deckId: 'd', resultId: 'g', title: 't' }],
    [{ action: 'get' }],
    [{ action: 'update', comboId: 'c1' }],
    [{ action: 'delete' }],
  ])('says what is missing before calling the site %#', async (params) => {
    const res = await manageComboTool.handler(params, user, 'tok')
    expect(res.success).toBe(false)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('update: sends only the fields given', async () => {
    mockFetch.mockResolvedValue(reply(200, { success: true, data: combo }) as any)
    await manageComboTool.handler({ action: 'update', comboId: 'c1', title: 'New', cards: [{ cardUniqueId: 'A', isKey: true }] }, user, 'tok')
    const call = lastCall()
    expect(call.method).toBe('PATCH')
    expect(call.url).toMatch(/\/api\/combos\/c1$/)
    expect(call.body).toEqual({ title: 'New', cards: [{ cardUniqueId: 'A', isKey: true }] })
  })

  it('delete: removes the combo', async () => {
    mockFetch.mockResolvedValue(reply(200, { success: true }) as any)
    const res = await manageComboTool.handler({ action: 'delete', comboId: 'c1' }, user, 'tok')
    expect(lastCall().method).toBe('DELETE')
    expect(res.success).toBe(true)
  })

  it('explains a refusal from the site', async () => {
    mockFetch.mockResolvedValue(reply(403, { error: 'Combos are managed on the website' }) as any)
    const res = await manageComboTool.handler({ action: 'delete', comboId: 'c1' }, user, 'tok')
    expect(res.success).toBe(false)
    expect(res.error).toContain('Combos are managed on the website')
  })
})
