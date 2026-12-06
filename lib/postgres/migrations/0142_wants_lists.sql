-- 0142: wants lists
--
-- A user's wants were one flat pool (wants_items keyed by user + printing).
-- They now live in named lists, the way inventory lives in binders:
--   users -> wants_lists -> wants_items
--
-- This migration changes no behaviour on its own:
--   - every user with wants gets one default list ("Main") holding all of them
--   - a wants item written WITHOUT a list lands in the writer's default list,
--     created on demand (trigger) — so every existing writer keeps working
--   - the one-printing-per-user rule becomes one-printing-per-LIST; with a
--     single list per user that is the same rule
--
-- Visibility columns mirror binders (see lib/binder/visibility.ts): the level
-- is the single source of truth; there is deliberately no is_public twin.
-- Idempotent.

CREATE TABLE IF NOT EXISTS wants_lists (
  id                     text PRIMARY KEY,
  user_id                text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name                   text NOT NULL,
  slug                   text NOT NULL,
  description            text,
  is_default             boolean NOT NULL DEFAULT false,
  visibility_level       visibility_level NOT NULL DEFAULT 'public',
  allow_in_matching      boolean NOT NULL DEFAULT true,
  allow_who_wants        boolean NOT NULL DEFAULT true,
  allow_discord_commands boolean NOT NULL DEFAULT true,
  hide_value             boolean NOT NULL DEFAULT false,
  pinned_in_nav          boolean NOT NULL DEFAULT false,
  archived               boolean NOT NULL DEFAULT false,
  created_at             timestamp NOT NULL DEFAULT now(),
  updated_at             timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wants_lists_user_id ON wants_lists (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS unique_wants_lists_user_slug ON wants_lists (user_id, slug);
-- at most one default list per user
CREATE UNIQUE INDEX IF NOT EXISTS unique_wants_lists_user_default ON wants_lists (user_id) WHERE is_default;
-- target for the same-owner foreign key on wants_items
CREATE UNIQUE INDEX IF NOT EXISTS unique_wants_lists_id_user ON wants_lists (id, user_id);

ALTER TABLE wants_items ADD COLUMN IF NOT EXISTS wants_list_id text;

-- One default list per user who already has wants, then move their items in.
INSERT INTO wants_lists (id, user_id, name, slug, is_default)
SELECT gen_random_uuid()::text, w.user_id, 'Main', 'main', true
FROM (SELECT DISTINCT user_id FROM wants_items) w
WHERE NOT EXISTS (
  SELECT 1 FROM wants_lists l WHERE l.user_id = w.user_id AND l.is_default
);

UPDATE wants_items wi
   SET wants_list_id = l.id
  FROM wants_lists l
 WHERE l.user_id = wi.user_id AND l.is_default AND wi.wants_list_id IS NULL;

-- A wants item written without a list goes to the writer's default list.
CREATE OR REPLACE FUNCTION wants_items_default_list() RETURNS trigger AS $$
DECLARE
  list_id text;
  new_id  text;
BEGIN
  IF NEW.wants_list_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT id INTO list_id FROM wants_lists WHERE user_id = NEW.user_id AND is_default;

  IF list_id IS NULL THEN
    new_id := gen_random_uuid()::text;
    BEGIN
      INSERT INTO wants_lists (id, user_id, name, slug, is_default)
      VALUES (new_id, NEW.user_id, 'Main', 'main', true);
      list_id := new_id;
    EXCEPTION WHEN unique_violation THEN
      -- Either another request created the default list first, or the slug
      -- "main" is taken by a non-default list.
      SELECT id INTO list_id FROM wants_lists WHERE user_id = NEW.user_id AND is_default;
      IF list_id IS NULL THEN
        INSERT INTO wants_lists (id, user_id, name, slug, is_default)
        VALUES (new_id, NEW.user_id, 'Main', 'main-' || substr(new_id, 1, 8), true);
        list_id := new_id;
      END IF;
    END;
  END IF;

  NEW.wants_list_id := list_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_wants_items_default_list ON wants_items;
CREATE TRIGGER trg_wants_items_default_list
  BEFORE INSERT ON wants_items
  FOR EACH ROW EXECUTE FUNCTION wants_items_default_list();

ALTER TABLE wants_items ALTER COLUMN wants_list_id SET NOT NULL;

-- An item's list must belong to the item's user; deleting a list removes its items.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wants_items_list_owner_fk') THEN
    ALTER TABLE wants_items
      ADD CONSTRAINT wants_items_list_owner_fk
      FOREIGN KEY (wants_list_id, user_id) REFERENCES wants_lists (id, user_id) ON DELETE CASCADE;
  END IF;
END $$;

-- One printing per LIST (was: per user).
CREATE UNIQUE INDEX IF NOT EXISTS unique_wants_list_printing ON wants_items (wants_list_id, printing_id);
DROP INDEX IF EXISTS unique_wants_user_printing;
