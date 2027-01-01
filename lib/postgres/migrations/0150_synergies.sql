-- 0150: synergies, and hand edits to card groups
--
-- A synergy is "this card works with those": a key card, its ingredients and
-- why. An ingredient is a single card or a card group (0149), each with a
-- rating and a reason. Pulsewave Harpoon works with cheap boost attacks
-- (great) and Twin Drive (great: two boosts in one card).
--
--   synergies            the key, a title, why it works, an optional note on
--                        what it needs ("3 boosts before it"). The key is one
--                        card, or a card group when the synergy is true of a
--                        whole kind of card: "any Hyper Driver" is four cards
--                        (red, yellow, blue, token).
--   synergy_ingredients  one row per card or group it works with
--   combos.synergy_id    a recorded game turn (0148) can be attached to a
--                        synergy as an example of it being done
--
-- A card group is a search, and a search cannot say "no on-hit, not worth
-- playing". So a group also takes hand edits per card:
--   card_group_overrides  excluded (left out of the group), and/or a rating
--                         and a note for one card inside it. Kept apart from
--                         card_group_members, which is rewritten every time
--                         the search is re-run.
--
-- Ratings: great / fine / playable. Same permissions as combos.
-- Idempotent.

CREATE TABLE IF NOT EXISTS card_group_overrides (
  group_id       text NOT NULL REFERENCES card_groups(id) ON DELETE CASCADE,
  card_unique_id text NOT NULL REFERENCES cards(card_unique_id) ON DELETE CASCADE,
  excluded       boolean NOT NULL DEFAULT false,
  rating         text,
  note           text,
  PRIMARY KEY (group_id, card_unique_id),
  CONSTRAINT card_group_overrides_rating_check CHECK (rating IS NULL OR rating IN ('great', 'fine', 'playable'))
);

CREATE TABLE IF NOT EXISTS synergies (
  id                  text PRIMARY KEY,
  author_id           text REFERENCES users(id) ON DELETE SET NULL,
  key_card_unique_id  text REFERENCES cards(card_unique_id) ON DELETE CASCADE,
  key_group_id        text REFERENCES card_groups(id) ON DELETE CASCADE,
  title               text NOT NULL,
  reason              text,
  requirement         text,
  created_at          timestamp NOT NULL DEFAULT now(),
  updated_at          timestamp NOT NULL DEFAULT now(),
  CONSTRAINT synergies_one_key CHECK ((key_card_unique_id IS NULL) <> (key_group_id IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_synergies_key_card ON synergies (key_card_unique_id);
CREATE INDEX IF NOT EXISTS idx_synergies_key_group ON synergies (key_group_id);
CREATE INDEX IF NOT EXISTS idx_synergies_author ON synergies (author_id);

CREATE TABLE IF NOT EXISTS synergy_ingredients (
  id             text PRIMARY KEY,
  synergy_id     text NOT NULL REFERENCES synergies(id) ON DELETE CASCADE,
  card_unique_id text REFERENCES cards(card_unique_id) ON DELETE CASCADE,
  group_id       text REFERENCES card_groups(id) ON DELETE CASCADE,
  rating         text NOT NULL DEFAULT 'fine',
  reason         text,
  position       integer NOT NULL DEFAULT 0,
  CONSTRAINT synergy_ingredients_one_target CHECK ((card_unique_id IS NULL) <> (group_id IS NULL)),
  CONSTRAINT synergy_ingredients_rating_check CHECK (rating IN ('great', 'fine', 'playable'))
);

CREATE INDEX IF NOT EXISTS idx_synergy_ingredients_synergy ON synergy_ingredients (synergy_id);
CREATE INDEX IF NOT EXISTS idx_synergy_ingredients_card ON synergy_ingredients (card_unique_id);
CREATE INDEX IF NOT EXISTS idx_synergy_ingredients_group ON synergy_ingredients (group_id);

ALTER TABLE combos ADD COLUMN IF NOT EXISTS synergy_id text REFERENCES synergies(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_combos_synergy ON combos (synergy_id);
