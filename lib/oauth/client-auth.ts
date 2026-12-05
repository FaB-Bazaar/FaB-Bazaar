// Client authentication shared by the OAuth endpoints that take it (token,
// revoke).
//
// client_secret_basic (RFC 6749 §2.3.1): credentials arrive as a Basic
// Authorization header of form-urlencoded `id:secret`. Our metadata advertises
// it, so fold it into the body the handlers read. Returns false when the
// header and body name different clients.
export function applyBasicClientAuth(req: Request, body: FormData): boolean {
  const header = req.headers.get('authorization');
  if (!header?.toLowerCase().startsWith('basic ')) return true;

  const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  const sep = decoded.indexOf(':');
  if (sep === -1) return true;

  const formDecode = (s: string) => decodeURIComponent(s.replace(/\+/g, ' '));
  const clientId = formDecode(decoded.slice(0, sep));
  const clientSecret = formDecode(decoded.slice(sep + 1));

  const bodyClientId = body.get('client_id');
  if (bodyClientId && bodyClientId !== clientId) return false;

  body.set('client_id', clientId);
  if (!body.get('client_secret')) body.set('client_secret', clientSecret);
  return true;
}

/** The request body (form or JSON) as FormData; null for any other content type. */
export async function readOAuthBody(req: Request): Promise<FormData | null> {
  const contentType = req.headers.get('content-type');
  if (contentType?.includes('application/x-www-form-urlencoded')) return req.formData();
  if (contentType?.includes('application/json')) {
    const json = await req.json();
    const body = new FormData();
    for (const [key, value] of Object.entries(json)) body.append(key, value as string);
    return body;
  }
  return null;
}
