/**
 * Route unit tests for "Have Volzar link the cards": auth + quota gates, body
 * validation, and that only words really in the text, naming a card that
 * really exists, come back wrapped in <InlineCard>. The LLM transport and the
 * card lookup are mocked; nothing leaves the test.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/services', () => ({
  userService: { getVolzarAccess: vi.fn() },
  llmUsageService: { getTodayRequestCount: vi.fn(), getTodayGlobalRequestCount: vi.fn(), recordTurn: vi.fn() },
  facetService: { getTagUsageCounts: vi.fn() },
  printingsService: { bulkResolveByName: vi.fn() },
}));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: vi.fn() }));
vi.mock('@/lib/ai/openrouter', () => ({ createLlm: vi.fn() }));

import { POST } from './route';
import { auth } from '@/auth';
import { userService, llmUsageService, printingsService } from '@/lib/services';
import { rateLimit } from '@/lib/rate-limit';
import { createLlm } from '@/lib/ai/openrouter';

const mockAuth = vi.mocked(auth as unknown as () => Promise<any>);
const mockAccess = vi.mocked(userService.getVolzarAccess);
const mockRateLimit = vi.mocked(rateLimit);
const mockUsed = vi.mocked(llmUsageService.getTodayRequestCount);
const mockUsedGlobal = vi.mocked(llmUsageService.getTodayGlobalRequestCount);
const mockRecord = vi.mocked(llmUsageService.recordTurn);
const mockCreateLlm = vi.mocked(createLlm);
const mockResolve = vi.mocked(printingsService.bulkResolveByName);

function scriptedLlm(reply: string) {
  return async function* () {
    yield { kind: 'text' as const, text: reply };
    yield { kind: 'usage' as const, usage: { prompt_tokens: 200, completion_tokens: 40 } };
    yield { kind: 'finish' as const, reason: 'stop' as const };
  };
}

function request(body: unknown): Request {
  return new Request('http://localhost:3000/api/volzar/tag-cards', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

const printing = (over: Record<string, unknown>) => ({ language: 'en', image_url: 'https://img.test/x', ...over });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.OPENROUTER_API_KEY = 'test-key';
  mockAuth.mockResolvedValue({ user: { id: 'u1', name: 'bob' } });
  mockAccess.mockResolvedValue({ success: true, data: { isSuperAdmin: false, volzarAccess: false, metafySupporterTier: null } } as any);
  mockRateLimit.mockResolvedValue({ success: true, remaining: 10, resetTime: Date.now() + 1000 } as any);
  mockUsed.mockResolvedValue({ success: true, data: 0 } as any);
  mockUsedGlobal.mockResolvedValue({ success: true, data: 0 } as any);
  mockRecord.mockResolvedValue({ success: true, data: undefined } as any);
  mockCreateLlm.mockReturnValue(scriptedLlm(
    '{"cards":[{"mention":"CnC","card":"Command and Conquer"},{"mention":"red Pummel","card":"Pummel","pitch":"red"},{"mention":"Sink Below","card":"Sink Below"},{"mention":"Bravo","card":"Made Up Card"}]}'
  ) as any);
  mockResolve.mockResolvedValue({ success: true, data: [
    { name: 'Command and Conquer', printings: [printing({ printing_id: 'cnc-fr', name: 'command and conquer', pitch: 1, language: 'fr' }), printing({ printing_id: 'cnc-en', name: 'command and conquer', pitch: 1 })] },
    { name: 'Pummel', pitch: 1, printings: [printing({ printing_id: 'pummel-red', name: 'pummel', pitch: 1 })] },
    { name: 'Sink Below', printings: [printing({ printing_id: 'sink-blue', name: 'sink below', pitch: 3 }), printing({ printing_id: 'sink-red', name: 'sink below', pitch: 1 })] },
    { name: 'Made Up Card', printings: [] },
  ] } as any);
});

describe('POST /api/volzar/tag-cards', () => {
  it('401s when signed out', async () => {
    mockAuth.mockResolvedValue(null);

    expect((await POST(request({ texts: ['CnC'] }))).status).toBe(401);
  });

  it('400s without any text, and on too much of it', async () => {
    expect((await POST(request({}))).status).toBe(400);
    expect((await POST(request({ texts: ['', '  '] }))).status).toBe(400);
    expect((await POST(request({ texts: ['x'.repeat(12_001)] }))).status).toBe(400);
    expect((await POST(request({ texts: [5] }))).status).toBe(400);
    expect(mockCreateLlm).not.toHaveBeenCalled();
  });

  it('links the cards in each text, in place, and reports how many', async () => {
    const res = await POST(request({ texts: ['Opened CnC vs Bravo.', '', 'A red Pummel, then Sink Below.'] }));

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.texts).toEqual([
      'Opened <InlineCard printingId="cnc-en">CnC</InlineCard> vs Bravo.',
      '',
      'A <InlineCard printingId="pummel-red">red Pummel</InlineCard>, then <InlineCard printingId="sink-red">Sink Below</InlineCard>.',
    ]);
    expect(json.data.linked).toBe(3);
  });

  it('looks each card up once, front faces only, with the pitch the writer named', async () => {
    await POST(request({ texts: ['CnC, a red Pummel, Sink Below and Bravo.'] }));

    expect(mockResolve).toHaveBeenCalledWith(
      [{ name: 'Command and Conquer' }, { name: 'Pummel', pitch: 1 }, { name: 'Sink Below' }, { name: 'Made Up Card' }],
      { frontFaceOnly: true },
    );
  });

  it('is metered as a Volzar message', async () => {
    await POST(request({ texts: ['CnC'] }));

    expect(mockRecord).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', promptTokens: 200, completionTokens: 40 }));
  });

  it('429s at the daily limit without calling the model', async () => {
    mockUsed.mockResolvedValue({ success: true, data: 50 } as any);

    expect((await POST(request({ texts: ['CnC'] }))).status).toBe(429);
    expect(mockCreateLlm).not.toHaveBeenCalled();
  });

  it('returns the text unchanged when the model finds nothing', async () => {
    mockCreateLlm.mockReturnValue(scriptedLlm('{"cards":[]}') as any);

    const json = await (await POST(request({ texts: ['No cards here.'] }))).json();

    expect(json.data).toEqual({ texts: ['No cards here.'], linked: 0 });
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it('502s when the model call fails', async () => {
    mockCreateLlm.mockReturnValue((async function* () { throw new Error('boom'); }) as any);

    expect((await POST(request({ texts: ['CnC'] }))).status).toBe(502);
  });
});
