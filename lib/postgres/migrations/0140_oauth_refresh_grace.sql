-- 0140: refresh-token rotation grace period
--
-- A refresh rotates the refresh token. If the client never receives the
-- response (timeout, crash) it would be left holding a dead token and the
-- player would have to reconnect. The previous refresh token is now kept for a
-- short grace period (PostgresOAuthFlowService.refreshAccessToken); presenting
-- it again answers with the SAME new token pair instead of minting another.
-- NULL = no rotation in grace. Idempotent.

ALTER TABLE oauth_access_tokens ADD COLUMN IF NOT EXISTS previous_refresh_token TEXT;
ALTER TABLE oauth_access_tokens ADD COLUMN IF NOT EXISTS previous_refresh_token_until TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_previous_refresh_token
  ON oauth_access_tokens (previous_refresh_token) WHERE previous_refresh_token IS NOT NULL;
