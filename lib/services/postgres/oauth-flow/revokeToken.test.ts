/**
 * Integration tests: token revocation (RFC 7009) — how an app ends a player's
 * link from its own side (they disconnected in the app, or deleted their
 * account there).
 *
 * Revoking either token of a grant ends the player's whole link with that app
 * (every token of that user for that client), as when the player removes the
 * app on FaB Bazaar. Only the app the token belongs to can revoke it, and a
 * client registered with a secret must prove it.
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

let userIds: string[];
let clients: Array<{ clientId: string; secret: string }>;

async function register() {
  const registered = await service.registerClient({
    client_name: 'revoke test',
    redirect_uris: [REDIRECT],
    token_endpoint_auth_method: 'client_secret_post',
  });
  if (!registered.success) throw new Error(registered.error);
  const client = { clientId: registered.data.client_id, secret: registered.data.client_secret as string };
  clients.push(client);
  const allowed = await service.addAllowlistEntry({ kind: 'client_id', value: client.clientId, label: 'test', access: 'all', createdBy: userIds[0] });
  if (!allowed.success) throw new Error(allowed.error);
  return client;
}

async function grant(client: { clientId: string; secret: string }, userId: string) {
  const code = await service.createAuthorizationCode({ clientId: client.clientId, userId, redirectUri: REDIRECT, scope: 'decks:write' });
  if (!code.success) throw new Error(code.error);
  const tokens = await service.exchangeAuthorizationCode({ code: code.data.code, clientId: client.clientId, clientSecret: client.secret, redirectUri: REDIRECT });
  if (!tokens.success) throw new Error(tokens.error);
  return tokens.data;
}

const isLive = async (accessToken: string) => (await service.isAccessTokenActive(accessToken) as { data: boolean }).data;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  userIds = [crypto.randomUUID(), crypto.randomUUID()];
  clients = [];
  await db.insert(users).values(userIds.map(id => ({ id, username: `test-${id}` })));
});

afterEach(async () => {
  const ids = clients.map(c => c.clientId);
  if (ids.length) {
    await db.delete(oauthAccessTokens).where(inArray(oauthAccessTokens.clientId, ids));
    await db.delete(oauthAuthorizationCodes).where(inArray(oauthAuthorizationCodes.clientId, ids));
    await db.delete(oauthAllowlist).where(inArray(oauthAllowlist.value, ids));
    await db.delete(oauthClients).where(inArray(oauthClients.clientId, ids));
  }
  await db.delete(users).where(inArray(users.id, userIds));
  vi.restoreAllMocks();
});

describe('revokeToken', () => {
  it("revoking the refresh token ends the player's link: no refresh, no API access", async () => {
    const app = await register();
    const tokens = await grant(app, userIds[0]);

    const result = await service.revokeToken({ token: tokens.refresh_token!, clientId: app.clientId, clientSecret: app.secret });

    expect(result).toEqual({ success: true, data: { revoked: true } });
    expect((await service.refreshAccessToken(tokens.refresh_token!, app.clientId, app.secret)).success).toBe(false);
    expect(await isLive(tokens.access_token)).toBe(false);
  });

  it('revoking the access token ends the link too, including other grants of that player to that app', async () => {
    const app = await register();
    const older = await grant(app, userIds[0]);
    const tokens = await grant(app, userIds[0]);

    expect(await service.revokeToken({ token: tokens.access_token, clientId: app.clientId, clientSecret: app.secret }))
      .toEqual({ success: true, data: { revoked: true } });
    expect(await isLive(tokens.access_token)).toBe(false);
    expect(await isLive(older.access_token)).toBe(false);
  });

  it("leaves other players' links with the app alone", async () => {
    const app = await register();
    const mine = await grant(app, userIds[0]);
    const theirs = await grant(app, userIds[1]);

    await service.revokeToken({ token: mine.refresh_token!, clientId: app.clientId, clientSecret: app.secret });

    expect(await isLive(theirs.access_token)).toBe(true);
  });

  it("another app cannot revoke a token that isn't its own", async () => {
    const app = await register();
    const other = await register();
    const tokens = await grant(app, userIds[0]);

    const result = await service.revokeToken({ token: tokens.refresh_token!, clientId: other.clientId, clientSecret: other.secret });

    expect(result).toEqual({ success: true, data: { revoked: false } });
    expect(await isLive(tokens.access_token)).toBe(true);
  });

  it('an unknown token is not an error', async () => {
    const app = await register();

    expect(await service.revokeToken({ token: 'not-a-token', clientId: app.clientId, clientSecret: app.secret }))
      .toEqual({ success: true, data: { revoked: false } });
  });

  it('refuses a client that does not prove its secret, revoking nothing', async () => {
    const app = await register();
    const tokens = await grant(app, userIds[0]);

    const withoutSecret = await service.revokeToken({ token: tokens.refresh_token!, clientId: app.clientId });
    const wrongSecret = await service.revokeToken({ token: tokens.refresh_token!, clientId: app.clientId, clientSecret: 'nope' });

    expect(withoutSecret).toEqual({ success: false, error: 'Invalid client credentials' });
    expect(wrongSecret).toEqual({ success: false, error: 'Invalid client credentials' });
    expect(await isLive(tokens.access_token)).toBe(true);
  });
});
