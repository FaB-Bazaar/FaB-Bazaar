-- 0149: card groups ("similar cards")
--
-- A card group is a named set of cards defined by a search, e.g.
-- "Cheap pressure boost attacks" = boost, attack, cost 1 or less, 4+ power.
--
--   card_groups         the name, a note, and the search: the /tags page's own
--                       filters as a URL query string (see
--                       lib/card-groups/group-rules.ts), so a group opens on
--                       /tags unchanged.
--   card_group_members  the cards the search matched when it was last run.
--                       Kept so "which groups is this card in" is one lookup;
--                       re-run when the group is saved and when it is read
--                       after members_refreshed_at has gone stale (a new set
--                       can add cards that match).
--
-- Any signed-in user makes groups and edits their own; only an admin deletes.
-- Idempotent.

CREATE TABLE IF NOT EXISTS card_groups (
  id                   text PRIMARY KEY,
  author_id            text REFERENCES users(id) ON DELETE SET NULL,
  name                 text NOT NULL,
  description          text,
  query                text NOT NULL,
  members_refreshed_at timestamp NOT NULL DEFAULT now(),
  created_at           timestamp NOT NULL DEFAULT now(),
  updated_at           timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_card_groups_author ON card_groups (author_id);

CREATE TABLE IF NOT EXISTS card_group_members (
  group_id       text NOT NULL REFERENCES card_groups(id) ON DELETE CASCADE,
  card_unique_id text NOT NULL REFERENCES cards(card_unique_id) ON DELETE CASCADE,
  position       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, card_unique_id)
);

CREATE INDEX IF NOT EXISTS idx_card_group_members_card ON card_group_members (card_unique_id);
