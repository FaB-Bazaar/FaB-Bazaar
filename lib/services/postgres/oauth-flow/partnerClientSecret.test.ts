/**
 * Integration tests: a confidential client (one registered with a secret)
 * must prove it with client_secret before it gets partner-scoped tokens —
 * on the code exchange AND on every refresh. Without that, a leaked refresh
 * token plus the public client_id is enough to keep minting access tokens.
 *
 * Full-access grants (MCP hosts, AI assistants) are left as they are until we
 * know what those clients send on refresh; public clients (auth method
 * "none") have no secret to send.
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
const PARTNER_SCOPE = 'decks:write';

let userId: string;
const clientIds: string[] = [];

async function register(authMethod: 'client_secret_post' | 'none') {
  const registered = await service.registerClient({
    client_name: 'partner client secret test',
    redirect_uris: [REDIRECT],
    token_endpoint_auth_method: authMethod,
  });
  if (!registered.success) throw new Error(registered.error);
  const { client_id: clientId, client_secret: secret } = registered.data;
  clientIds.push(clientId);
  const allowed = await service.addAllowlistEntry({ kind: 'client_id', value: clientId, label: 'test', access: 'all', createdBy: userId });
  if (!allowed.success) throw new Error(allowed.error);
  return { clientId, secret: secret as string };
}

async function code(clientId: string, scope: string) {
  const created = await service.createAuthorizationCode({ clientId, userId, redirectUri: REDIRECT, scope });
  if (!created.success) throw new Error(created.error);
  return created.data.code;
}

async function grant(clientId: string, scope: string, clientSecret?: string) {
  const tokens = await service.exchangeAuthorizationCode({ code: await code(clientId, scope), clientId, clientSecret, redirectUri: REDIRECT });
  if (!tokens.success) throw new Error(tokens.error);
  return tokens.data;
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  userId = crypto.randomUUID();
  await db.insert(users).values({ id: userId, username: `test-${userId}` });
});

afterEach(async () => {
  await db.delete(oauthAccessTokens).where(inArray(oauthAccessTokens.clientId, clientIds));
  await db.delete(oauthAuthorizationCodes).where(inArray(oauthAuthorizationCodes.clientId, clientIds));
  await db.delete(oauthAllowlist).where(inArray(oauthAllowlist.value, clientIds));
  await db.delete(oauthClients).where(inArray(oauthClients.clientId, clientIds));
  await db.delete(users).where(eq(users.id, userId));
  clientIds.length = 0;
  vi.restoreAllMocks();
});

describe('confidential client, partner grant', () => {
  it('refuses a refresh without the client secret', async () => {
    const { clientId, secret } = await register('client_secret_post');
    const tokens = await grant(clientId, PARTNER_SCOPE, secret);

    const result = await service.refreshAccessToken(tokens.refresh_token!, clientId);

    expect(result.success).toBe(false);
  });

  it('refuses a refresh with the wrong client secret', async () => {
    const { clientId, secret } = await register('client_secret_post');
    const tokens = await grant(clientId, PARTNER_SCOPE, secret);

    const result = await service.refreshAccessToken(tokens.refresh_token!, clientId, 'not-the-secret');

    expect(result.success).toBe(false);
  });

  it('refreshes with the right client secret', async () => {
    const { clientId, secret } = await register('client_secret_post');
    const tokens = await grant(clientId, PARTNER_SCOPE, secret);

    const result = await service.refreshAccessToken(tokens.refresh_token!, clientId, secret);

    expect(result.success).toBe(true);
  });

  it('refuses the code exchange without the client secret', async () => {
    const { clientId } = await register('client_secret_post');

    const result = await service.exchangeAuthorizationCode({ code: await code(clientId, PARTNER_SCOPE), clientId, redirectUri: REDIRECT });

    expect(result.success).toBe(false);
  });
});

describe('unchanged', () => {
  it('a public client refreshes a partner grant without a secret', async () => {
    const { clientId } = await register('none');
    const tokens = await grant(clientId, PARTNER_SCOPE);

    expect((await service.refreshAccessToken(tokens.refresh_token!, clientId)).success).toBe(true);
  });

  it('a confidential client refreshes a full-access grant without a secret (AI assistants, for now)', async () => {
    const { clientId } = await register('client_secret_post');
    const tokens = await grant(clientId, 'read write');

    expect((await service.refreshAccessToken(tokens.refresh_token!, clientId)).success).toBe(true);
  });
});
