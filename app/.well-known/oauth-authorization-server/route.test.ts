import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

describe('GET /.well-known/oauth-authorization-server', () => {
  it('advertises the revocation endpoint and how clients authenticate to it', async () => {
    const res = await GET(new NextRequest('https://fabbazaar.app/.well-known/oauth-authorization-server'));
    const metadata = await res.json();

    expect(metadata.revocation_endpoint).toBe('https://fabbazaar.app/oauth/revoke');
    expect(metadata.revocation_endpoint_auth_methods_supported).toEqual(['client_secret_basic', 'client_secret_post', 'none']);
  });
});
