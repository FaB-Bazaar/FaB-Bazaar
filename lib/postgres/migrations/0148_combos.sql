-- 0148: the combo library
--
-- A combo is one turn of a recorded game: the same frozen snapshot an article
-- `combo-turn` section holds, saved once so several articles and the card
-- pages can show it without copying it.
--
--   combos       the turn, its title / notes / captions, and who added it
--   combo_cards  the cards it is filed under. Filled from the turn's plays and
--                pitches when the combo is made, then editable. is_key marks
--                the few cards the combo is really about (card pages list a
--                combo only under its key cards).
--
-- Any signed-in user adds combos and edits their own; only an admin deletes
-- (rules in lib/combos/combo-rules.ts). A removed account leaves its combos
-- behind with no author.
-- Idempotent.

CREATE TABLE IF NOT EXISTS combos (
  id               text PRIMARY KEY,
  author_id        text REFERENCES users(id) ON DELETE SET NULL,
  title            text NOT NULL,
  description      text,
  hero_id          text,
  opponent_hero_id text,
  snapshot         jsonb NOT NULL,
  captions         jsonb NOT NULL DEFAULT '[]'::jsonb,
  printings        jsonb,
  step_cards       jsonb,
  source_result_id text,
  source_turn      integer,
  created_at       timestamp NOT NULL DEFAULT now(),
  updated_at       timestamp NOT NULL DEFAULT now()
);

-- One combo per author per game turn: saving the same turn again returns it.
CREATE UNIQUE INDEX IF NOT EXISTS combos_author_source_unique
  ON combos (author_id, source_result_id, source_turn)
  WHERE source_result_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_combos_hero ON combos (hero_id);
CREATE INDEX IF NOT EXISTS idx_combos_author ON combos (author_id);
CREATE INDEX IF NOT EXISTS idx_combos_created ON combos (created_at DESC);

CREATE TABLE IF NOT EXISTS combo_cards (
  combo_id       text NOT NULL REFERENCES combos(id) ON DELETE CASCADE,
  card_unique_id text NOT NULL REFERENCES cards(card_unique_id) ON DELETE CASCADE,
  is_key         boolean NOT NULL DEFAULT false,
  position       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (combo_id, card_unique_id)
);

CREATE INDEX IF NOT EXISTS idx_combo_cards_card ON combo_cards (card_unique_id);
