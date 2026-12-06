-- 0141: binders.is_public is derived from visibility_level
--
-- A binder carried two answers to "can other people see this?": the legacy
-- is_public boolean and visibility_level. Nothing on the server kept them in
-- step, and readers checked whichever one they were written against, so a
-- binder set to private by level alone was still readable through code that
-- checked is_public.
--
-- visibility_level is now the single source of truth and is_public becomes a
-- GENERATED column (public / unlisted = true), so the two cannot disagree and
-- a direct write to is_public is refused by the database.
--
-- Existing rows that disagree are settled toward the MORE PRIVATE reading, so
-- this migration never makes a binder more visible than it was:
--   - no level            -> level from is_public
--   - friends (never enforced, behaved as private) -> private
--   - is_public = false but a viewable level       -> private
--   - level private but is_public = true           -> stays private
--     (is_public turns false when the column is regenerated)
-- Idempotent.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'binders'::regclass AND attname = 'is_public'
      AND NOT attisdropped AND attgenerated = ''
  ) THEN
    UPDATE binders
       SET visibility_level = CASE WHEN is_public THEN 'public' ELSE 'private' END::visibility_level
     WHERE visibility_level IS NULL;

    UPDATE binders SET visibility_level = 'private' WHERE visibility_level = 'friends';

    UPDATE binders
       SET visibility_level = 'private'
     WHERE NOT is_public AND visibility_level IN ('public', 'unlisted');

    DROP INDEX IF EXISTS idx_binders_is_public;
    ALTER TABLE binders DROP COLUMN is_public;
    ALTER TABLE binders
      ADD COLUMN is_public boolean
      GENERATED ALWAYS AS (visibility_level IN ('public', 'unlisted')) STORED;
  END IF;
END $$;

ALTER TABLE binders ALTER COLUMN visibility_level SET DEFAULT 'public';
ALTER TABLE binders ALTER COLUMN visibility_level SET NOT NULL;
ALTER TABLE binders ALTER COLUMN is_public SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_binders_is_public ON binders (is_public) WHERE is_public = true;
