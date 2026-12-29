import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({ deckService: { getEventSummaries: vi.fn() } }));

import { GET } from './route';
import { deckService } from '@/lib/services';

const mockSummaries = vi.mocked(deckService.getEventSummaries);
const get = (qs: string) => GET(new NextRequest(`http://localhost/api/decks/events${qs}`));

describe('GET /api/decks/events', () => {
  beforeEach(() => {
    mockSummaries.mockReset();
    mockSummaries.mockResolvedValue({ success: true, data: [] });
  });

  it('asks for one month when no window is named', async () => {
    const res = await get('?year=2026&month=8');
    expect(res.status).toBe(200);
    expect(mockSummaries).toHaveBeenCalledWith(2026, 8, 1);
  });

  it('passes a window of months through', async () => {
    await get('?year=2026&month=8&months=3');
    expect(mockSummaries).toHaveBeenCalledWith(2026, 8, 3);
  });

  it('keeps the window between 1 and 12 months', async () => {
    await get('?year=2026&month=8&months=500');
    expect(mockSummaries).toHaveBeenLastCalledWith(2026, 8, 12);
    await get('?year=2026&month=8&months=0');
    expect(mockSummaries).toHaveBeenLastCalledWith(2026, 8, 1);
    await get('?year=2026&month=8&months=abc');
    expect(mockSummaries).toHaveBeenLastCalledWith(2026, 8, 1);
  });

  it('rejects a request with no month or year', async () => {
    const res = await get('?months=3');
    expect(res.status).toBe(400);
    expect(mockSummaries).not.toHaveBeenCalled();
  });
});
