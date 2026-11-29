-- 0138: which saved version a deck is being worked from
--
-- Versions (0133) are immutable copies; deck_cards is the one editable list.
-- To try a variation, an editor opens a saved version and starts editing from
-- it ("Edit this version" puts that version's cards back into deck_cards).
-- `decks.working_from_version` remembers which version that was, so the page
-- can say "Version 2 — edited" and offer to save the changes as a new version.
-- Saving a version also points it at the version just saved. NULL = never
-- started from or saved as a version (every existing deck). Idempotent.

ALTER TABLE decks ADD COLUMN IF NOT EXISTS working_from_version INTEGER;
