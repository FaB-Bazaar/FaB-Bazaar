-- 0151: tier lists
--
-- A tier list is a player's named ranking of heroes ("Road to Nationals 2027
-- A"): ordered tiers, each with a label, a colour and heroes. The My Results
-- page shows one tab per list and sets the player's own record against it.
-- Made by hand on the site, or by an assistant reading someone's picture.
--
--   tier_lists.format  one format per list: cc / silver_age / blitz /
--                      living_legend / commoner (which hero cards it holds)
--   tier_lists.tiers   [{ label, color, heroes: [talishar hero id, ...] }],
--                      top tier first; checked by lib/tier-lists/tier-list.ts
--
-- Private to the owner. Idempotent.

CREATE TABLE IF NOT EXISTS tier_lists (
  id          text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  format      text NOT NULL DEFAULT 'cc',
  tiers       jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at  timestamp NOT NULL DEFAULT now(),
  updated_at  timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tier_lists_user ON tier_lists (user_id, created_at);
