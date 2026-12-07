-- 0143: buy lists, and an offer price on their cards
--
-- A wants list is now one of two KINDS:
--   wants   — what you are looking to trade for (who-wants, trade matching)
--   buylist — what you will pay for. Public by default and opened at its own
--             address, but for other people kept out of everything "wants".
-- The rules live in lib/wants/list-visibility.ts; this only stores the kind.
--
-- A card on a buy list can carry an offer, one of:
--   max_price     — a fixed dollar amount (the column already existed, unused)
--   price_percent — a percent of TCG low, so the offer follows the market
-- Never both (check constraint). Maths in lib/wants/offer-price.ts.
--
-- Lists made with the earlier "Private buy list" starting point (private, every
-- use switched off, value hidden) become buy lists and keep their privacy.
-- The default "Main" list is always a wants list.
-- Idempotent.

ALTER TABLE wants_lists ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'wants';

UPDATE wants_lists
   SET kind = 'buylist'
 WHERE kind = 'wants'
   AND NOT is_default
   AND visibility_level = 'private'
   AND NOT allow_in_matching AND NOT allow_who_wants AND NOT allow_discord_commands
   AND hide_value;

ALTER TABLE wants_items ADD COLUMN IF NOT EXISTS price_percent real;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wants_lists_kind_check') THEN
    ALTER TABLE wants_lists ADD CONSTRAINT wants_lists_kind_check CHECK (kind IN ('wants', 'buylist'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wants_lists_default_is_wants') THEN
    ALTER TABLE wants_lists ADD CONSTRAINT wants_lists_default_is_wants CHECK (NOT is_default OR kind = 'wants');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wants_items_one_offer') THEN
    ALTER TABLE wants_items ADD CONSTRAINT wants_items_one_offer CHECK (max_price IS NULL OR price_percent IS NULL);
  END IF;
END $$;
