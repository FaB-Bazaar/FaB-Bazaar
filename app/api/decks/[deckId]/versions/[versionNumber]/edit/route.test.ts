import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({ deckService: { editFromVersion: vi.fn() } }));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));

import { POST } from './route';
import { deckService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import { DECK_VERSION_NOT_EDITABLE, DECK_VERSION_NOT_FOUND } from '@/lib/deck/deck-versions';

const editFromVersion = vi.mocked(deckService.editFromVersion);
const auth = vi.mocked(authenticateRequest);
const call = (versionNumber: string) =>
  POST(new NextRequest(`http://localhost/api/decks/deck123/versions/${versionNumber}/edit`, { method: 'POST' }),
    { params: Promise.resolve({ deckId: 'deck123', versionNumber }) });

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ success: true, userId: 'u1' } as any);
});

describe('POST /api/decks/[deckId]/versions/[versionNumber]/edit', () => {
  it('401s when not signed in', async () => {
    auth.mockResolvedValue({ success: false, error: 'Unauthorized' } as any);
    expect((await call('2')).status).toBe(401);
    expect(editFromVersion).not.toHaveBeenCalled();
  });

  it('accepts OAuth callers like the other versions routes', async () => {
    editFromVersion.mockResolvedValue({ success: true, data: { versionNumber: 2, savedFirst: null, missing: [] } });
    await call('2');
    expect(auth.mock.calls[0][2]).toEqual({ allowOAuth: true });
  });

  it('starts editing from the version and returns what happened', async () => {
    const data = { versionNumber: 2, savedFirst: null, missing: ['Vanished Card'] };
    editFromVersion.mockResolvedValue({ success: true, data });
    const res = await call('2');
    expect(res.status).toBe(200);
    expect(editFromVersion).toHaveBeenCalledWith('deck123', 'u1', 2);
    expect(await res.json()).toEqual({ success: true, data });
  });

  it.each(['0', 'abc', '1.5', '99999999999'])('400s for the version number "%s"', async (bad) => {
    expect((await call(bad)).status).toBe(400);
    expect(editFromVersion).not.toHaveBeenCalled();
  });

  it('404s for a version the deck does not have', async () => {
    editFromVersion.mockResolvedValue({ success: false, error: DECK_VERSION_NOT_FOUND });
    expect((await call('9')).status).toBe(404);
  });

  it('403s when the caller cannot edit the deck', async () => {
    editFromVersion.mockResolvedValue({ success: false, error: DECK_VERSION_NOT_EDITABLE });
    expect((await call('2')).status).toBe(403);
  });

  it('500s without passing a database error through', async () => {
    editFromVersion.mockResolvedValue({ success: false, error: 'Failed query: delete from "deck_cards"' });
    const res = await call('2');
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('deck_cards');
  });
});
