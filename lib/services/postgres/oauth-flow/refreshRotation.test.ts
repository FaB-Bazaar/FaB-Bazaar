/**
 * Integration tests: refresh-token rotation.
 *
 *  - Partner grants get a ROLLING 30-day window: each refresh pushes the
 *    refresh token's expiry forward (the client proves its secret every time).
 *    Full-access grants (AI assistants) keep the fixed window from connect.
 *  - Rotation is compare-and-set, and the previous refresh token keeps working
 *    for a short grace period, answering with the SAME new pair — so a lost
 *    refresh response can be retried and two refreshes at once both end up
 *    holding the one live token.
 *
 * Runs against local Postgres. Requires POSTGRES_URL and JWT_SECRET in .env.local.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, oauthClients, oauthAccessTokens, oauthAuthorizationCodes, oauthAllowlist } from '@/lib/postgres/schema';
import { PostgresOAuthFlowService } from './PostgresOAuthFlowService';

const service = new PostgresOAuthFlowService();
const REDIRECT = 'https://partner.example/callback';
const DAY = 24 * 3600 * 1000;

let userId: string;
let clientId: string;
let secret: string;

async function grant(scope: string) {
  const code = await service.createAuthorizationCode({ clientId, userId, redirectUri: REDIRECT, scope });
  if (!code.success) throw new Error(code.error);
  const tokens = await service.exchangeAuthorizationCode({ code: code.data.code, clientId, clientSecret: secret, redirectUri: REDIRECT });
  if (!tokens.success) throw new Error(tokens.error);
  return tokens.data;
}

const refresh = (refreshToken: string) => service.refreshAccessToken(refreshToken, clientId, secret);

async function refreshExpiry(refreshToken: string) {
  const [row] = await db
    .select({ at: oauthAccessTokens.refreshTokenExpiresAt })
    .from(oauthAccessTokens)
    .where(eq(oauthAccessTokens.refreshToken, refreshToken));
  return row.at!.getTime();
}

/** Pretend the player connected long ago: the refresh token has one day left. */
async function oneDayLeft(refreshToken: string) {
  await db
    .update(oauthAccessTokens)
    .set({ refreshTokenExpiresAt: new Date(Date.now() + DAY) })
    .where(eq(oauthAccessTokens.refreshToken, refreshToken));
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  userId = crypto.randomUUID();
  await db.insert(users).values({ id: userId, username: `test-${userId}` });
  const registered = await service.registerClient({
    client_name: 'refresh rotation test',
    redirect_uris: [REDIRECT],
    token_endpoint_auth_method: 'client_secret_post',
  });
  if (!registered.success) throw new Error(registered.error);
  clientId = registered.data.client_id;
  secret = registered.data.client_secret as string;
  const allowed = await service.addAllowlistEntry({ kind: 'client_id', value: clientId, label: 'test', access: 'all', createdBy: userId });
  if (!allowed.success) throw new Error(allowed.error);
});

afterEach(async () => {
  vi.useRealTimers();
  await db.delete(oauthAccessTokens).where(eq(oauthAccessTokens.clientId, clientId));
  await db.delete(oauthAuthorizationCodes).where(eq(oauthAuthorizationCodes.clientId, clientId));
  await db.delete(oauthAllowlist).where(inArray(oauthAllowlist.value, [clientId]));
  await db.delete(oauthClients).where(eq(oauthClients.clientId, clientId));
  await db.delete(users).where(eq(users.id, userId));
  vi.restoreAllMocks();
});

describe('rolling window', () => {
  it('a partner refresh pushes the refresh expiry 30 days out again', async () => {
    const tokens = await grant('decks:write');
    await oneDayLeft(tokens.refresh_token!);

    const result = await refresh(tokens.refresh_token!);
    if (!result.success) throw new Error(result.error);

    expect(await refreshExpiry(result.data.refresh_token!)).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it('a full-access refresh keeps the window from connect', async () => {
    const tokens = await grant('read write');
    await oneDayLeft(tokens.refresh_token!);

    const result = await refresh(tokens.refresh_token!);
    if (!result.success) throw new Error(result.error);

    expect(await refreshExpiry(result.data.refresh_token!)).toBeLessThan(Date.now() + 2 * DAY);
  });
});

describe('rotation', () => {
  it('a refresh issues tokens different from the ones it replaces, even within the same second', async () => {
    const tokens = await grant('decks:write');

    const result = await refresh(tokens.refresh_token!);
    if (!result.success) throw new Error(result.error);

    expect(result.data.refresh_token).not.toBe(tokens.refresh_token);
    expect(result.data.access_token).not.toBe(tokens.access_token);
  });
});

describe('rotation grace period', () => {
  it('retrying the previous refresh token right away gives the same new tokens', async () => {
    const tokens = await grant('decks:write');
    const first = await refresh(tokens.refresh_token!);
    if (!first.success) throw new Error(first.error);

    const retry = await refresh(tokens.refresh_token!);

    expect(retry.success).toBe(true);
    if (!retry.success) return;
    expect(retry.data.refresh_token).toBe(first.data.refresh_token);
    expect(retry.data.access_token).toBe(first.data.access_token);
  });

  it('the previous refresh token stops working after the grace period', async () => {
    const tokens = await grant('decks:write');
    const first = await refresh(tokens.refresh_token!);
    if (!first.success) throw new Error(first.error);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 61_000);

    expect((await refresh(tokens.refresh_token!)).success).toBe(false);
  });

  it('a refresh token two rotations old does not work', async () => {
    const tokens = await grant('decks:write');
    const first = await refresh(tokens.refresh_token!);
    if (!first.success) throw new Error(first.error);
    const second = await refresh(first.data.refresh_token!);
    if (!second.success) throw new Error(second.error);

    expect((await refresh(tokens.refresh_token!)).success).toBe(false);
  });

  it('two refreshes at once both succeed with the same live token', async () => {
    const tokens = await grant('decks:write');

    const [a, b] = await Promise.all([refresh(tokens.refresh_token!), refresh(tokens.refresh_token!)]);
    if (!a.success || !b.success) throw new Error(`a=${JSON.stringify(a)} b=${JSON.stringify(b)}`);

    expect(a.data.refresh_token).toBe(b.data.refresh_token);
    expect((await refresh(a.data.refresh_token!)).success).toBe(true);
  });
});
