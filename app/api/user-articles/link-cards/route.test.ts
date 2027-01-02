/**
 * Route unit tests for "Link the cards" (no AI): auth, body validation, and
 * that card names found in the text come back wrapped in <InlineCard> with a
 * real printing. The card list and the printing lookup are mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({
  printingsService: { getScanNameIndex: vi.fn(), bulkResolveByName: vi.fn() },
}));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));

import { POST } from './route';
import { printingsService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';

const mockAuth = vi.mocked(authenticateRequest);
const mockIndex = vi.mocked(printingsService.getScanNameIndex);
const mockResolve = vi.mocked(printingsService.bulkResolveByName);

const request = (body: unknown) =>
  new NextRequest('http://localhost/api/user-articles/link-cards', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

const printing = (over: Record<string, unknown>) => ({ language: 'en', image_url: 'https://img.test/x', ...over });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
  mockIndex.mockResolvedValue({ success: true, data: [
    { name: 'Command and Conquer', pitches: [1], translations: [] },
    { name: 'Pummel', pitches: [1, 2, 3], translations: [] },
    { name: 'Sink Below', pitches: [1, 2, 3], translations: [] },
    { name: 'Bravo, Showstopper', pitches: [null], translations: [] },
  ] } as any);
  mockResolve.mockResolvedValue({ success: true, data: [
    { name: 'Command and Conquer', printings: [printing({ printing_id: 'cnc-fr', pitch: 1, language: 'fr' }), printing({ printing_id: 'cnc-en', pitch: 1 })] },
    { name: 'Pummel', pitch: 1, printings: [printing({ printing_id: 'pummel-red', pitch: 1 })] },
    { name: 'Sink Below', printings: [printing({ printing_id: 'sink-blue', pitch: 3 }), printing({ printing_id: 'sink-red', pitch: 1 })] },
  ] } as any);
});

describe('POST /api/user-articles/link-cards', () => {
  it('401s when signed out', async () => {
    mockAuth.mockResolvedValue({ success: false, error: 'nope' } as any);

    expect((await POST(request({ texts: ['Sink Below'] }))).status).toBe(401);
  });

  it('400s on a body that is not a list of strings, and on too much text', async () => {
    expect((await POST(request({}))).status).toBe(400);
    expect((await POST(request({ texts: [5] }))).status).toBe(400);
    expect((await POST(request({ texts: ['x'.repeat(50_001)] }))).status).toBe(400);
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it('links the cards in each text, in place, and reports how many', async () => {
    const res = await POST(request({ texts: ['Kept command and conquer vs Bravo, Showstopper.', '', 'A red Pummel, then Sink Below.'] }));

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.texts).toEqual([
      'Kept <InlineCard printingId="cnc-en">command and conquer</InlineCard> vs Bravo, Showstopper.',
      '',
      'A <InlineCard printingId="pummel-red">red Pummel</InlineCard>, then <InlineCard printingId="sink-red">Sink Below (red)</InlineCard>.',
    ]);
    expect(json.data.linked).toBe(3);
  });

  it('looks each card up once, front faces only, with the pitch the writer named', async () => {
    await POST(request({ texts: ['Sink Below, a red Pummel, Sink Below.'] }));

    expect(mockResolve).toHaveBeenCalledWith([{ name: 'Sink Below' }, { name: 'Pummel', pitch: 1 }], { frontFaceOnly: true });
  });

  it('returns the text unchanged, without a lookup, when it names no card', async () => {
    const json = await (await POST(request({ texts: ['No cards here.'] }))).json();

    expect(json.data).toEqual({ texts: ['No cards here.'], linked: 0 });
    expect(mockResolve).not.toHaveBeenCalled();
  });
});
