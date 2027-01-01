/** GET /api/combos/counts — how many combos each card is in (public, for tile badges). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({ comboService: { countCombosByCard: vi.fn() } }));

import { GET } from './route';
import { comboService } from '@/lib/services';

const mockCount = vi.mocked(comboService.countCombosByCard);
const get = (query: string) => GET(new NextRequest(`http://localhost/api/combos/counts${query}`));

beforeEach(() => { mockCount.mockReset(); });

describe('GET /api/combos/counts', () => {
  it('returns the counts for the cards asked about', async () => {
    mockCount.mockResolvedValue({ success: true, data: { A: 2 } });
    const res = await get('?cardUniqueIds=A,B,,A');
    expect(res.status).toBe(200);
    expect(mockCount).toHaveBeenCalledWith(['A', 'B']);
    expect(await res.json()).toEqual({ success: true, data: { A: 2 } });
  });

  it('answers with nothing when no cards are named, without asking the database', async () => {
    const res = await get('');
    expect(await res.json()).toEqual({ success: true, data: {} });
    expect(mockCount).not.toHaveBeenCalled();
  });

  it('refuses more cards than one screen holds', async () => {
    const ids = Array.from({ length: 201 }, (_, i) => `c${i}`).join(',');
    expect((await get(`?cardUniqueIds=${ids}`)).status).toBe(400);
  });

  it('reports a service failure as 500', async () => {
    mockCount.mockResolvedValue({ success: false, error: 'boom' });
    expect((await get('?cardUniqueIds=A')).status).toBe(500);
  });
});
