-- 0139: a saved version can be updated in place
--
-- Versions (0133) were write-once. A player who points Talishar at a version
-- (0134) and keeps tuning it wants THAT version to change, not a new one each
-- time (owner call, 2026-11). "Update version N" overwrites the version's
-- snapshot + content_hash with the deck's current cards; `updated_at` records
-- when (NULL = never updated since it was saved). Idempotent.

ALTER TABLE deck_versions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP;
